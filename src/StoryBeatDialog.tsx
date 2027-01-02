import { createPortal } from 'react-dom'
import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { caption, readAnnotation } from './annotations'
import { showMarkerDialog, type BeatEdit } from './beats'
import {
  assignmentEdits,
  assignments,
  milestones,
  threadList,
  type Assignment,
  type Threads,
  type Thread,
} from './plotting'
import type { ThreadEdit } from './types/vault'

type Choice = Pick<Thread, 'id' | 'title'>

function Memberships({
  threads,
  rows,
  setRows,
}: {
  threads: Choice[]
  rows: Assignment[]
  setRows: (rows: Assignment[]) => void
}) {
  const unused = threads.filter((t) => !rows.some((row) => row.thread === t.id))
  return (
    <fieldset>
      <legend>Plot threads</legend>
      {rows.map((row, index) => {
        const replace = (next: Assignment) => setRows(rows.map((r) => (r === row ? next : r)))
        const options = [...new Set([...milestones, ...(row.milestone ? [row.milestone] : [])])]
        return (
          <div className="beat-assignment" key={index}>
            <label>
              Thread
              <select
                name="thread"
                value={row.thread}
                disabled={!threads.length}
                onChange={(e) =>
                  replace({ thread: e.target.value, milestone: e.target.value ? row.milestone : undefined })
                }
              >
                <option value="">Unassigned</option>
                {threads.map((t) => (
                  <option key={t.id} value={t.id} disabled={row.thread !== t.id && !unused.includes(t)}>
                    {t.title}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Milestone
              <select
                name="milestone"
                value={row.milestone ?? ''}
                disabled={!row.thread}
                onChange={(e) => replace({ ...row, milestone: e.target.value || undefined })}
              >
                <option value="">No milestone</option>
                {options.map((m) => (
                  <option key={m} value={m}>
                    {caption(m.replace('-', ' '))}
                  </option>
                ))}
              </select>
            </label>
            {rows.length > 1 && (
              <button
                type="button"
                aria-label={'Remove thread ' + (index + 1)}
                onClick={() => setRows(rows.filter((r) => r !== row))}
              >
                ×
              </button>
            )}
          </div>
        )
      })}
      {!threads.length && <small>Create a thread in Story Timeline to link this beat.</small>}
      {!!unused.length && rows.every((row) => row.thread) && (
        <button type="button" onClick={() => setRows([...rows, { thread: '' }])}>
          + Add thread
        </button>
      )}
    </fieldset>
  )
}

export function StoryBeatDialog({
  value,
  save,
  close,
  busy,
  children,
  threads,
  initial,
}: {
  value: string
  save: (text: string, selected: Assignment[]) => void
  close: () => void
  busy: boolean
  children?: ReactNode
  threads?: Choice[]
  initial: Assignment[]
}) {
  const [slot] = useState(() => document.createElement('div'))
  const saveButton = useRef<HTMLButtonElement>(null)
  const [draft, setDraft] = useState<Assignment[]>()
  const rows = draft ?? (initial.length ? initial : [{ thread: '' }])
  const submit = useEffectEvent((text: string) => {
    if (!busy)
      save(
        text,
        rows.filter((row) => row.thread),
      )
    return false as const
  })
  const cancel = useEffectEvent(close)
  useLayoutEffect(() => {
    slot.className = 'beat-memberships'
    const marker = showMarkerDialog('beat', value, submit, true, cancel, slot)
    const { dialog } = marker
    saveButton.current = marker.submit
    return () => {
      dialog.onclose = null
      dialog.close()
      dialog.remove()
    }
  }, [value, slot])
  useLayoutEffect(() => {
    saveButton.current!.disabled = busy
  }, [value, busy])
  return createPortal(
    <>
      {threads && <Memberships threads={threads} rows={rows} setRows={setDraft} />}
      {children}
    </>,
    slot,
  )
}

export function ManuscriptBeatDialog({
  edit,
  save,
  close,
}: {
  edit: BeatEdit
  save: (text: string, threads: ThreadEdit[]) => Promise<void>
  close: () => void
}) {
  const [source, setSource] = useState<Threads>()
  const [error, report] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    let active = true
    invoke<Threads>('plot_files')
      .then((value) => {
        if (active) setSource(value ?? {})
      })
      .catch((reason) => {
        if (active) {
          report(String(reason))
          setSource({})
        }
      })
    return () => {
      active = false
    }
  }, [])
  const errors: string[] = []
  const arcs = threadList(source ?? {}, errors)
  return (
    <StoryBeatDialog
      value={edit.value}
      close={close}
      busy={busy || !source}
      threads={source && arcs}
      initial={assignments(arcs, readAnnotation('beat', edit.value)?.id)}
      save={async (text, selected) => {
        setBusy(true)
        try {
          const id = readAnnotation('beat', text)!.id!
          await save(text, assignmentEdits(source!, arcs, new Map([[id, selected]])))
          close()
        } catch (e) {
          report(String(e))
          setBusy(false)
        }
      }}
    >
      {errors.map((message) => (
        <small key={message}>{message}</small>
      ))}
      {error && <span role="alert">{error}</span>}
    </StoryBeatDialog>
  )
}
