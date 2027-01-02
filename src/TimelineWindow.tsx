import { jsonObject } from './jsonObject'
import { useTimelinePreferences } from './timelinePreferences'
import type { OutlineMove } from './useOutlineDrag'
import { useEffect, useEffectEvent, useMemo, useRef, useState } from 'react'
import { invoke } from '@tauri-apps/api/core'
import {
  StoryTimeline,
  initialView,
  zoomLevels,
  type TimelineProps,
  type TimelineView,
} from './StoryTimeline'
import type { Beat } from './plotting'
import type { PlotChange, VaultFile } from './types/vault'

type Status = Pick<
  TimelineProps,
  'preferenceKey' | 'dark' | 'nord' | 'busy' | 'indexWarning' | 'plotVersion'
> & {
  path?: string
  create: boolean
}
type Snapshot = Pick<TimelineProps, 'files' | 'entities'> & { revision: string }
type Request =
  | { type: 'ready' | 'close' | 'refresh' | 'create' | 'settings' }
  | { type: 'view'; patch: Partial<TimelineView> }
  | { type: 'move'; change: OutlineMove; revision: string }
  | { type: 'open'; path: string; beat?: Beat; revision: string }
  | { type: 'save'; change: PlotChange; revision: string }
type Reply =
  | { type: 'init'; snapshot: Snapshot; status: Status; view: TimelineView }
  | { type: 'snapshot'; snapshot: Snapshot }
  | { type: 'status'; status: Status }
  | { type: 'result'; files?: VaultFile[]; error?: string }
  | { type: 'clear' }

function nativeWindow(session: string, action: 'open' | 'check' | 'close') {
  return invoke<boolean>('timeline_window', { session, action })
}

export function TimelineHost({ saved, ...props }: TimelineProps & { saved: VaultFile[] }) {
  const [session, connect] = useState('')
  const [error, report] = useState('')
  const orderKey = 'threadmark.timeline.threadOrder.' + props.preferenceKey
  const viewKey = 'threadmark.timeline.view.' + props.preferenceKey
  const preferences = useTimelinePreferences()
  const [view, setView] = useState(() => {
    const next = { ...initialView }
    const stored = jsonObject(localStorage.getItem(viewKey))
    if (preferences.zoom === 'fit') next.zoom = null
    if (
      preferences.zoom === 'remember' &&
      (stored.zoom === null || (typeof stored.zoom === 'number' && zoomLevels.includes(stored.zoom)))
    )
      next.zoom = stored.zoom
    if (
      preferences.height &&
      typeof stored.height === 'number' &&
      stored.height >= 100 &&
      Number.isFinite(stored.height)
    )
      next.height = stored.height
    if (preferences.sections) {
      for (const field of ['threadsOpen', 'characters', 'places'] as const) {
        if (typeof stored[field] === 'boolean') next[field] = stored[field]
      }
      if (Array.isArray(stored.folded) && stored.folded.every((id) => typeof id === 'string'))
        next.folded = stored.folded
    }
    try {
      const ids: unknown = JSON.parse(localStorage.getItem(orderKey) ?? '[]')
      if (Array.isArray(ids) && ids.every((id) => typeof id === 'string')) next.threadOrder = ids
    } catch {
      /* Ignore invalid local preferences. */
    }
    return next
  })
  const { zoom, height, threadsOpen, characters, places, folded } = view
  useEffect(() => {
    localStorage.setItem(
      viewKey,
      JSON.stringify({
        zoom: preferences.zoom === 'remember' ? zoom : undefined,
        height: preferences.height ? height : undefined,
        ...(preferences.sections && { threadsOpen, characters, places, folded }),
      }),
    )
  }, [viewKey, preferences, zoom, height, threadsOpen, characters, places, folded])
  useEffect(() => {
    if (view.threadOrder.length) localStorage.setItem(orderKey, JSON.stringify(view.threadOrder))
  }, [orderKey, view.threadOrder])
  const update = (patch: Partial<TimelineView>) => setView((old) => ({ ...old, ...patch }))
  const { preferenceKey, entities, dark, nord, busy, indexWarning, plotVersion } = props
  const path = props.active?.path
  const create = !!props.create
  const status = useMemo(
    () => ({ preferenceKey, dark, nord, busy, indexWarning, plotVersion, path, create }),
    [preferenceKey, dark, nord, busy, indexWarning, plotVersion, path, create],
  )
  // Never send pane buffers or Story Bible documents to the companion window.
  const chapters = useMemo(
    () => ({
      files: saved.filter((file) => file.path.startsWith('Chapters/')),
      revision: crypto.randomUUID(),
    }),
    [saved],
  )
  const snapshot = useMemo(() => ({ ...chapters, entities }), [chapters, entities])
  const channel = useRef<BroadcastChannel | null>(null)
  const receive = useEffectEvent((request: Request, send: (reply: Reply) => void) => {
    switch (request.type) {
      case 'ready':
        return send({ type: 'init', snapshot, status, view })
      case 'close':
        return connect('')
      case 'view':
        return update(request.patch)
      case 'settings':
        return props.settings()
      case 'refresh':
        if (!busy) props.refresh()
        return
      case 'create':
        return props.create?.()
      case 'move':
        if (!busy && request.revision === snapshot.revision) props.move(request.change)
        return
      case 'open': {
        const file = props.files.find((f) => f.path === request.path)
        if (file && request.revision === snapshot.revision) props.open(file, request.beat)
        return
      }
      case 'save':
        if (busy || request.revision !== snapshot.revision) {
          return send({ type: 'result', error: 'Manuscript changed. Review the timeline and try again.' })
        }
        props.save(
          request.change,
          (files) => send({ type: 'result', files }),
          (error) => send({ type: 'result', error }),
        )
    }
  })
  useEffect(() => {
    if (!session) return
    const bus = new BroadcastChannel('timeline-' + session)
    channel.current = bus
    let disposed = false
    let timer: number
    const send = (reply: Reply) => {
      if (!disposed) bus.postMessage(reply)
    }
    const startup = window.setTimeout(() => {
      report('Timeline window did not connect. Try detaching again.')
      connect('')
    }, 15000)
    bus.onmessage = (event: MessageEvent<Request>) => {
      if (event.data.type === 'ready') window.clearTimeout(startup)
      receive(event.data, send)
    }
    async function watch(action: 'open' | 'check') {
      try {
        const alive = await nativeWindow(session, action)
        if (disposed) {
          if (action === 'open') await nativeWindow(session, 'close')
          return
        }
        if (!alive) connect('')
        else timer = window.setTimeout(() => void watch('check'), 1000)
      } catch (reason) {
        if (!disposed) {
          report(String(reason))
          connect('')
        }
      }
    }
    void watch('open')
    return () => {
      send({ type: 'clear' })
      disposed = true
      window.clearTimeout(startup)
      window.clearTimeout(timer)
      channel.current = null
      bus.close()
      void nativeWindow(session, 'close').catch((reason) => report(String(reason)))
    }
  }, [session])
  useEffect(() => {
    channel.current?.postMessage({ type: 'snapshot', snapshot })
  }, [snapshot])
  useEffect(() => {
    channel.current?.postMessage({ type: 'status', status })
  }, [status])
  useEffect(() => {
    if (!props.expanded) connect('')
  }, [props.expanded])
  if (session) return null
  return (
    <>
      {error && props.expanded && <div role="alert">{error}</div>}
      <StoryTimeline
        {...props}
        view={view}
        update={update}
        transfer={() => {
          report('')
          connect(crypto.randomUUID())
        }}
      />
    </>
  )
}

export function DetachedTimeline({ label }: { label: string }) {
  const [data, setData] = useState<Extract<Reply, { type: 'init' }>>()
  const pending = useRef<{ done(files: VaultFile[]): void; failed(error: string): void } | null>(null)
  const channel = useRef<BroadcastChannel | null>(null)
  const send = (request: Request) => channel.current?.postMessage(request)
  useEffect(() => {
    const bus = new BroadcastChannel(label)
    channel.current = bus
    bus.onmessage = ({ data: reply }: MessageEvent<Reply>) => {
      switch (reply.type) {
        case 'init':
          return setData(reply)
        case 'clear':
          return setData(undefined)
        case 'status':
          return setData((old) => old && { ...old, status: reply.status })
        case 'snapshot':
          return setData(
            (old) =>
              old && {
                ...old,
                snapshot: {
                  ...reply.snapshot,
                  files:
                    old.snapshot.revision === reply.snapshot.revision
                      ? old.snapshot.files
                      : reply.snapshot.files,
                },
              },
          )
        case 'result': {
          const callback = pending.current
          pending.current = null
          if (reply.files) callback?.done(reply.files)
          else callback?.failed(reply.error ?? 'Timeline save failed.')
        }
      }
    }
    send({ type: 'ready' })
    return () => {
      bus.close()
      channel.current = null
      pending.current = null
    }
  }, [label])
  const status = data?.status
  useEffect(() => {
    document.body.classList.toggle('dark', !!status?.dark)
    document.body.classList.toggle('nord', !!status?.nord && status.dark)
    document.body.classList.toggle('nord-light', !!status?.nord && !status.dark)
  }, [status])
  if (!data || !status) return null
  const { files, entities, revision } = data.snapshot
  return (
    <StoryTimeline
      {...status}
      detached
      expanded
      view={data.view}
      files={files}
      entities={entities}
      active={files.find((file) => file.path === status.path)}
      settings={() => send({ type: 'settings' })}
      transfer={() => send({ type: 'close' })}
      update={(patch) => {
        setData((old) => old && { ...old, view: { ...old.view, ...patch } })
        send({ type: 'view', patch })
      }}
      create={status.create ? () => send({ type: 'create' }) : undefined}
      move={(change) => send({ type: 'move', change, revision })}
      open={(file, beat) => send({ type: 'open', path: file.path, beat, revision })}
      refresh={() => send({ type: 'refresh' })}
      save={(change, done, failed) => {
        if (pending.current) return
        pending.current = { done, failed }
        send({ type: 'save', change, revision })
      }}
    />
  )
}
