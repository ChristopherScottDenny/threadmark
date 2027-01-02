import { useOutlineDrag, type OutlineMove } from './useOutlineDrag'
import { StoryBeatDialog } from './StoryBeatDialog'
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { orderedFiles, title } from './Explorer'
import { Modal } from './Modal'
import { caption, readAnnotation } from './annotations'
import {
  prepareThread,
  markerValue,
  type DraftBeat,
  updateBeat,
  indexBeats,
  milestones,
  identifyBeat,
  threadList,
  assignments,
  assignmentEdits,
  type Assignment,
  type Arc,
  writeThread,
  type Beat,
  type Thread,
  type Threads,
} from './plotting'
import { TimelineEntities } from './TimelineEntities'
import type { EditorEntity, PlotChange, ThreadEdit, VaultFile } from './types/vault'
import { ThreadColor, markerColor, timelineTheme } from './ThreadColor'
import { useMarkers, milestoneSymbol } from './MilestoneMarkers'
import './timeline.css'

export type TimelineProps = {
  plotVersion: number
  preferenceKey: string
  entities: EditorEntity[]
  indexWarning: string
  nord: boolean
  dark: boolean
  expanded: boolean
  files: VaultFile[]
  active?: VaultFile
  busy: boolean
  move(change: OutlineMove): void
  open(file: VaultFile, beat?: Beat): void
  create?: () => void
  settings(): void
  refresh(): void
  save: (change: PlotChange, done: (saved: VaultFile[]) => void, failed: (reason: string) => void) => void
}
type Inspector = { type: 'inspect'; beat: Beat } | { type: 'create'; chapter: number; thread?: string }
type Panel =
  | Inspector
  | { type: 'thread'; id: string; arc?: Arc; rows: DraftBeat[]; editing?: DraftBeat; draftTitle?: string }
  | { type: 'link'; arc: Arc; id?: string }
const labelWidth = 208
const defaultWidth = 144
const heightLimit = () => Math.max(100, Math.floor(window.innerHeight * 0.48))
export const zoomLevels = [24, 48, 72, 108, defaultWidth, 180, 216, 288]
export const initialView = {
  height: 250,
  zoom: defaultWidth as number | null,
  threadsOpen: true,
  folded: [] as string[],
  threadOrder: [] as string[],
  characters: true,
  places: true,
  heatmap: false,
  undo: undefined as PlotChange | undefined,
}
export type TimelineView = typeof initialView
export function StoryTimeline(
  props: TimelineProps & {
    detached?: boolean
    transfer: () => void
    view: TimelineView
    update: (patch: Partial<TimelineView>) => void
  },
) {
  const { view, update } = props
  const { zoom, folded, threadsOpen, undo } = view
  const setZoom = (zoom: number | null) => update({ zoom })
  const { expanded } = props
  const theme = timelineTheme(props.nord, props.dark)
  const dragOrigin = useRef(0)
  const threadTitle = useRef<HTMLInputElement>(null)
  const [limit, setLimit] = useState(heightLimit)
  const [source, setSource] = useState<Threads>()
  const [refresh, reload] = useState(0)
  const [error, report] = useState('')
  const markers = useMarkers()
  const [panel, setPanel] = useState<Panel>()
  function show(next?: Panel) {
    setPanel(next)
    if (next) report('')
  }
  useEffect(() => {
    if (!expanded) return
    let cancelled = false
    setSource(undefined)
    report('')
    invoke<Threads>('plot_files')
      .then((value) => {
        if (!cancelled) setSource(value)
      })
      .catch((reason) => {
        if (!cancelled) report(String(reason))
      })
    return () => {
      cancelled = true
    }
  }, [expanded, refresh, props.plotVersion])

  const files = useMemo(
    () => orderedFiles(props.files.filter((f) => f.path.startsWith('Chapters/'))),
    [props.files],
  )
  const scroll = useRef<HTMLDivElement>(null)
  const [available, setAvailable] = useState(0)
  useLayoutEffect(() => {
    const element = scroll.current
    if (!element) return
    const measure = () => {
      setAvailable(Math.max(0, element.clientWidth - labelWidth))
      setLimit(heightLimit())
    }
    window.addEventListener('resize', measure)
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => {
      window.removeEventListener('resize', measure)
      observer.disconnect()
    }
  }, [expanded])
  const width = zoom ?? Math.max(1, Math.floor((available / Math.max(1, files.length)) * 64) / 64)
  const inset = Math.min(4, width / 6)
  const compact = width < 72
  const previousWidth = useRef(width)
  useLayoutEffect(() => {
    const element = scroll.current
    const old = previousWidth.current
    previousWidth.current = width
    if (!element || old === width) return
    // Keep the active chapter visible, or preserve the center when browsing elsewhere.
    const active = props.active ? files.indexOf(props.active) : -1
    const center = (element.scrollLeft + available / 2) / old
    const visible = active >= 0 && Math.abs(active + 0.5 - center) * old <= available / 2
    element.scrollLeft = (visible ? active + 0.5 : center) * width - available / 2
  }, [width, available, files, props.active])
  const smaller = zoomLevels.filter((n) => n < width).at(-1)
  const larger = zoomLevels.find((n) => n > width)

  const { beats, errors, arcs } = useMemo(() => {
    const index = indexBeats(expanded ? files : [])
    const arcs = threadList(source ?? {}, index.errors)
    const rank = new Map(view.threadOrder.map((id, i) => [id, i]))
    arcs.sort((a, b) => (rank.get(a.id) ?? rank.size) - (rank.get(b.id) ?? rank.size))
    return { ...index, arcs }
  }, [source, files, expanded, view.threadOrder])

  // Marker offsets and chapter selectors belong to the snapshot that opened the form.
  useEffect(() => {
    setPanel(undefined)
  }, [files])

  function commit(change: PlotChange, reverse = false) {
    props.save(
      change,
      (saved) => {
        const { threads, chapters } = change
        if (threads.length) {
          const next = { ...source }
          for (const thread of threads) {
            if (thread.body === null) delete next[thread.name]
            else next[thread.name] = thread.body
          }
          setSource(next)
        }
        update({
          undo: reverse
            ? undefined
            : {
                threads: threads.map(({ name, before, body }) => ({ name, before: body, body: before })),
                chapters: chapters.map((c) => ({
                  path: c.path,
                  before: saved.find((f) => f.path === c.path)!.body,
                  body: c.before,
                })),
              },
        })
        show(undefined)
        report('')
      },
      report,
    )
  }

  function edit(name: string, thread: Thread | null, chapters: PlotChange['chapters'] = []) {
    const before = source?.[name] ?? null
    const change: ThreadEdit = { name, before, body: thread && writeThread(thread, before ?? undefined) }
    commit({ chapters, threads: [change] })
  }

  function inspect(panel: Inspector, value: string, selected: Assignment[]) {
    const beat = panel.type === 'inspect' ? panel.beat : undefined
    const chapter = panel.type === 'create' ? panel.chapter : panel.beat.chapter
    const id = readAnnotation('beat', value)!.id!
    const threads = assignmentEdits(source!, arcs, new Map([[id, selected]]))
    const chapters = updateBeat(files[chapter], beat, value)
    if (threads.length || chapters.length) commit({ chapters, threads })
    else show(undefined)
  }

  const drag = useOutlineDrag((change) => {
    update({ undo: undefined })
    props.move(change)
  }, props.busy || !!errors.length)
  const dragThread = useOutlineDrag(({ source, target, after }) => {
    const moved = arcs.find((arc) => arc.name === source.path)
    const remaining = arcs.filter((arc) => arc !== moved)
    const index = remaining.findIndex((arc) => arc.name === target.path)
    if (!moved || index < 0) return
    remaining.splice(index + Number(after), 0, moved)
    update({ threadOrder: remaining.map((arc) => arc.id) })
  }, arcs.length < 2)
  const beatLocations = useMemo(() => {
    const counts = new Map<string, number>()
    return new Map(
      beats.map((b) => {
        const key = b.chapter + '.' + b.scene
        const beat = (counts.get(key) ?? 0) + 1
        counts.set(key, beat)
        return [b, { path: files[b.chapter].path, scene: b.scene, beat, label: b.label }]
      }),
    )
  }, [beats, files])
  function column(file: VaultFile, row?: string) {
    return drag({ path: file.path, scene: 'last' }, 'column', row)
  }

  function creationCell(chapter: number, thread?: Arc) {
    const file = files[chapter]
    const label = 'Create beat in ' + title(file) + (thread ? ' for ' + thread.title : '')
    return (
      <button
        className="plot-cell plot-create"
        {...column(file)}
        key={file.path}
        title={label}
        aria-label={label}
        disabled={props.busy || !source}
        aria-current={file === props.active}
        onClick={() => show({ type: 'create', chapter, thread: thread?.id })}
      >
        ＋
      </button>
    )
  }

  function bar(beat: Beat, color: string, arc?: Arc) {
    const milestone = arc?.beats.find((b) => b.id === beat.id)?.milestone
    const symbol = milestone ? milestoneSymbol(markers, milestone) : ''
    const row = [arc?.id, beat.chapter, beat.from].join(':')
    return (
      <div className="plot-row" key={row}>
        <div className="plot-label">
          <button
            disabled={props.busy || !source}
            title="Edit thread and milestone"
            onClick={() => show({ type: 'inspect', beat })}
          >
            {milestone ? caption(milestone.replace('-', ' ')) : arc ? 'Set milestone' : 'Unassigned'}
          </button>
          <button
            disabled={props.busy || !source}
            title="Inspect beat"
            aria-label={'Inspect ' + beat.label}
            onClick={() => show({ type: 'inspect', beat })}
          >
            ✎
          </button>
        </div>
        {files.map((file, i) => (
          <div
            key={file.path}
            {...column(file, row)}
            onDoubleClick={() => {
              if (!props.busy && source) show({ type: 'create', chapter: i, thread: arc?.id })
            }}
            aria-current={file === props.active}
            className="plot-cell"
          />
        ))}
        <div
          className="plot-bar"
          style={{
            left: labelWidth + inset + width * beat.chapter,
            width: width - 2 * inset,
            borderColor: color,
            background: 'color-mix(in srgb, ' + color + ' 18%, var(--paper))',
          }}
        >
          <button
            {...drag(beatLocations.get(beat)!, 'row', row)}
            title={[
              beat.label,
              beat.sceneName,
              milestone && caption(milestone.replace('-', ' ')),
              'Click to open or drag to move with prose',
            ]
              .filter(Boolean)
              .join(' · ')}
            onClick={() => props.open(files[beat.chapter], beat)}
          >
            {symbol && (
              <b aria-hidden="true" style={{ color }}>
                {symbol}{' '}
              </b>
            )}
            {beat.label}
          </button>
        </div>
      </div>
    )
  }

  function openThread(arc: Arc) {
    const rows = arc.beats.flatMap(({ id, milestone }) => {
      const beat = beats.find((b) => b.id === id)
      return beat
        ? [{ id, milestone, beat, chapter: beat.chapter, label: beat.label, value: markerValue(beat.raw) }]
        : []
    })
    show({ type: 'thread', id: arc.id, arc, rows })
  }

  function threadBeats(p: Extract<Panel, { type: 'thread' }>) {
    const { rows } = p
    function add(beat?: Beat) {
      const chapter =
        beat?.chapter ??
        Math.max(
          0,
          files.findIndex((f) => f.path === props.active?.path),
        )
      const row = {
        id: beat?.id || crypto.randomUUID(),
        beat,
        chapter,
        label: beat?.label ?? '',
        value: beat ? markerValue(beat.raw) : '',
      }
      if (beat) show({ ...p, rows: [...rows, row] })
      else details(row)
    }
    function change(row: DraftBeat, patch: Partial<DraftBeat>) {
      setPanel({ ...p, rows: rows.map((r) => (r === row ? { ...r, ...patch } : r)) })
    }
    function details(row: DraftBeat) {
      const draftTitle = threadTitle.current?.value
      show({ ...p, editing: row, draftTitle })
    }
    const editing = p.editing
    const options = arcs.filter((a) => a.id !== p.id).map(({ id, title }) => ({ id, title }))
    options.unshift({ id: p.id, title: p.draftTitle?.trim() || 'New plot thread' })
    return (
      <section className="thread-beats" aria-label="Thread beats">
        {editing && (
          <StoryBeatDialog
            value={editing.value}
            busy={props.busy}
            threads={options}
            initial={[
              ...(editing.unlinked ? [] : [{ thread: p.id, milestone: editing.milestone }]),
              ...(editing.selected ?? assignments(arcs, editing.id)).filter((a) => a.thread !== p.id),
            ]}
            close={() => show({ ...p, editing: undefined })}
            save={(text, selected) => {
              const own = selected.find((a) => a.thread === p.id)
              const row = {
                ...editing,
                value: text,
                label: readAnnotation('beat', text)!.label,
                selected,
                milestone: own?.milestone,
                unlinked: !own,
              }
              show({
                ...p,
                editing: undefined,
                rows: rows.includes(editing) ? rows.map((r) => (r === editing ? row : r)) : [...rows, row],
              })
            }}
          />
        )}
        <strong>Beats</strong>
        {rows.map((row, i) => (
          <div className="thread-beat" key={row.id} role="group" aria-label={'Beat ' + (i + 1)}>
            <button
              type="button"
              className="thread-beat-label"
              title={row.label}
              aria-label={'Edit beat details: ' + row.label}
              onClick={() => details(row)}
            >
              {row.label} ✎
            </button>
            {row.unlinked ? (
              <small>Unlinked on save</small>
            ) : (
              <select
                aria-label="Milestone"
                value={row.milestone ?? ''}
                onChange={(e) => change(row, { milestone: e.target.value || undefined })}
              >
                <option value="">No milestone</option>
                {[...new Set([...milestones, ...(row.milestone ? [row.milestone] : [])])].map((m) => (
                  <option key={m} value={m}>
                    {caption(m.replace('-', ' '))}
                  </option>
                ))}
              </select>
            )}
            <button
              type="button"
              aria-label="Remove from list"
              onClick={() => show({ ...p, rows: rows.filter((r) => r !== row) })}
            >
              ×
            </button>
            {row.beat ? (
              <small>{title(files[row.chapter])} · Shared edits apply to the manuscript</small>
            ) : (
              <select
                aria-label="Chapter"
                value={row.chapter}
                onChange={(e) => change(row, { chapter: Number(e.target.value) })}
              >
                {files.map((file, index) => (
                  <option key={file.path} value={index}>
                    {title(file)}
                  </option>
                ))}
              </select>
            )}
          </div>
        ))}
        <div className="thread-add">
          <button type="button" disabled={!files.length} onClick={() => add()}>
            + Add beat
          </button>
          {!!beats.length && (
            <select
              aria-label="Link existing beat"
              value=""
              onChange={(e) => add(beats[Number(e.target.value)])}
            >
              <option value="" disabled>
                Link existing beat…
              </option>
              {beats.map(
                (beat, i) =>
                  !rows.some((r) => r.beat === beat) && (
                    <option key={i} value={i}>
                      {title(files[beat.chapter])} · {beat.label}
                    </option>
                  ),
              )}
            </select>
          )}
        </div>
        {!files.length && <small>Create a chapter to add beats.</small>}
      </section>
    )
  }

  function dialog(p: Panel) {
    const close = () => show(undefined)
    const arc = 'arc' in p ? p.arc : undefined
    if (p.type === 'inspect' || p.type === 'create') {
      return (
        <StoryBeatDialog
          value={p.type === 'inspect' ? markerValue(p.beat.raw) : ''}
          threads={arcs}
          initial={
            p.type === 'inspect' ? assignments(arcs, p.beat.id) : p.thread ? [{ thread: p.thread }] : []
          }
          busy={props.busy}
          close={close}
          save={(text, selected) => {
            try {
              inspect(p, text, selected)
            } catch (reason) {
              report(String(reason))
            }
          }}
        >
          {p.type === 'create' && <small>Saved at the end of {title(files[p.chapter])}.</small>}
          {error && <span role="alert">{error}</span>}
          {props.busy && <small>Waiting for manuscript changes to save…</small>}
        </StoryBeatDialog>
      )
    }
    const membership = p.type === 'link' && p.id ? p.arc.beats.find((b) => b.id === p.id) : undefined
    return (
      <Modal className="plot-dialog" onCancel={close}>
        <form
          onSubmit={(event) => {
            event.preventDefault()
            const data = new FormData(event.currentTarget)
            const field = (key: string) => String(data.get(key) ?? '').trim()
            try {
              if (p.type === 'thread') {
                const id = p.id
                if (!field('title')) throw Error('Enter a title.')
                const draft = prepareThread(files, p.rows)
                // Keep unresolved links and custom membership fields when editing a thread.
                const links =
                  arc?.beats.flatMap((link) => {
                    const row = draft.beats.find((b) => b.id === link.id)
                    if (row) return [{ ...link, ...row }]
                    return beats.some((b) => b.id === link.id) ? [] : [link]
                  }) ?? []
                links.push(...draft.beats.filter((row) => !arc?.beats.some((link) => link.id === row.id)))
                const name = arc?.name ?? id + '.md'
                const before = source![name] ?? null
                const body = writeThread(
                  { id, title: field('title'), color: field('color'), beats: links },
                  before ?? undefined,
                )
                const changes = new Map<string, Assignment[]>()
                for (const row of p.rows) if (row.selected) changes.set(row.id, row.selected)
                const other = assignmentEdits(
                  source!,
                  arcs.filter((a) => a.id !== id),
                  changes,
                )
                commit({ chapters: draft.chapters, threads: [{ name, before, body }, ...other] })
              } else if (p.type === 'link') {
                const beat = beats[Number(field('beat'))]
                if (!p.id && !beat) throw Error('Choose a beat first.')
                const id = p.id || beat?.id || crypto.randomUUID()
                const chapters = p.id || beat.id ? [] : identifyBeat(files[beat.chapter], beat, id)
                const links = p.arc.beats.filter((b) => b.id !== id)
                links.push({ ...membership, id, milestone: field('milestone') || undefined })
                edit(p.arc.name, { ...p.arc, beats: links }, chapters)
              }
            } catch (e) {
              report(String(e))
            }
          }}
        >
          {p.type === 'thread' ? (
            <>
              <strong>{arc ? 'Edit thread' : 'New plot thread'}</strong>
              <label>
                Thread title
                <input ref={threadTitle} name="title" required autoFocus defaultValue={arc?.title} />
              </label>
              <ThreadColor
                colors={theme.colors}
                current={arc?.color}
                used={arcs.map((a) => a.color.toLowerCase())}
              />
              {threadBeats(p)}
              {arc && (
                <button
                  type="button"
                  onClick={() => {
                    if (
                      confirm('Remove ' + arc.title + ' and its thread file? Manuscript beats will remain.')
                    )
                      edit(arc.name, null)
                  }}
                >
                  Remove thread
                </button>
              )}
            </>
          ) : (
            <>
              <strong>{p.arc.title}</strong>
              {membership ? (
                <span>{beats.find((b) => b.id === p.id)?.label ?? 'Missing beat ' + p.id}</span>
              ) : (
                <label>
                  Beat
                  <select required name="beat" defaultValue="">
                    <option value="" disabled>
                      Choose an existing beat
                    </option>
                    {beats.map(
                      (b, i) =>
                        !p.arc.beats.some((m) => m.id === b.id) && (
                          <option key={i} value={i}>
                            {title(files[b.chapter])} · {b.label}
                          </option>
                        ),
                    )}
                  </select>
                </label>
              )}
              <label>
                Milestone
                <select name="milestone" defaultValue={membership?.milestone ?? ''}>
                  <option value="">None</option>
                  {milestones.map((m) => (
                    <option key={m} value={m}>
                      {caption(m.replace('-', ' '))}
                    </option>
                  ))}
                </select>
              </label>
              {membership && (
                <button
                  disabled={props.busy}
                  type="button"
                  onClick={() =>
                    edit(p.arc.name, { ...p.arc, beats: p.arc.beats.filter((b) => b.id !== p.id) })
                  }
                >
                  Unlink beat
                </button>
              )}
            </>
          )}
          {error && <span role="alert">{error}</span>}
          {props.busy && <small>Waiting for manuscript changes to save…</small>}
          <div>
            <button type="button" onClick={close}>
              Cancel
            </button>{' '}
            <button disabled={props.busy}>Save</button>
          </div>
        </form>
      </Modal>
    )
  }

  const unassigned = beats.filter((b) => !arcs.some((a) => a.beats.some((m) => m.id === b.id)))
  if (!expanded) return null
  const size = Math.min(view.height, limit)
  const setHeight = (value: number) => update({ height: Math.max(100, Math.min(limit, Math.round(value))) })
  return (
    <section id="plot" style={{ '--paper': theme.paper } as CSSProperties} aria-label="Story Timeline">
      {!props.detached && (
        <div
          className="plot-edge"
          role="separator"
          tabIndex={0}
          aria-label="Timeline height"
          aria-orientation="horizontal"
          aria-valuemin={100}
          aria-valuemax={limit}
          aria-valuenow={size}
          onPointerDown={(event) => {
            if (event.button !== 0 || !event.isPrimary) return
            event.currentTarget.setPointerCapture(event.pointerId)
            dragOrigin.current = event.clientY + size
          }}
          onPointerMove={(event) => {
            if (event.currentTarget.hasPointerCapture(event.pointerId))
              setHeight(dragOrigin.current - event.clientY)
          }}
          onKeyDown={(event) => {
            if (event.key === 'ArrowUp') setHeight(size + 16)
            else if (event.key === 'ArrowDown') setHeight(size - 16)
            else if (event.key === 'Home') setHeight(100)
            else if (event.key === 'End') setHeight(limit)
            else return
            event.preventDefault()
          }}
        />
      )}
      <div className="plot-tools">
        <strong>Story Timeline</strong>
        <button onClick={props.transfer}>{props.detached ? 'Redock' : 'Detach'}</button>
        <button
          disabled={props.busy || !source}
          onClick={() => show({ type: 'thread', id: crypto.randomUUID(), rows: [] })}
        >
          + Thread
        </button>
        <button disabled={!props.create} onClick={props.create}>
          + Beat
        </button>
        <button
          aria-label="Story Timeline settings"
          title="Story Timeline settings"
          onClick={() => props.settings()}
        >
          ⚙
        </button>
        <button disabled={!undo || props.busy} onClick={() => undo && commit(undo, true)}>
          Undo timeline edit
        </button>
        <button
          disabled={props.busy}
          onClick={() => {
            props.refresh()
            reload(refresh + 1)
          }}
        >
          Reload
        </button>
        <div role="group" aria-label="Timeline zoom" className="plot-zoom">
          <button disabled={!smaller} aria-label="Zoom out" onClick={() => smaller && setZoom(smaller)}>
            −
          </button>
          <button
            aria-label="Reset timeline zoom"
            title="Reset to 100%"
            onClick={() => setZoom(defaultWidth)}
          >
            {Math.round((width / defaultWidth) * 100)}%
          </button>
          <button disabled={!larger} aria-label="Zoom in" onClick={() => larger && setZoom(larger)}>
            +
          </button>
          <button
            aria-pressed={zoom === null}
            disabled={!files.length}
            onClick={() => setZoom(zoom === null ? defaultWidth : null)}
          >
            Fit manuscript
          </button>
        </div>
      </div>
      <div ref={scroll} className="plot-scroll" style={{ height: props.detached ? undefined : size }}>
        {error && <p role="alert">{error}</p>}
        {errors.map((message, i) => (
          <p role="alert" key={i}>
            {message}. Repair in Markdown and reload.
          </p>
        ))}
        {!files.length && <p>Create a chapter to start plotting.</p>}
        <div
          className="plot-sheet"
          data-compact={compact}
          style={
            {
              width: labelWidth + width * files.length,
              '--chapter-width': width + 'px',
              '--label-width': labelWidth + 'px',
            } as CSSProperties
          }
        >
          <div className="plot-row plot-head">
            <button
              className="plot-label"
              aria-expanded={threadsOpen}
              onClick={() => update({ threadsOpen: !threadsOpen })}
            >
              {threadsOpen ? '▾' : '▸'} Plot threads
            </button>
            {files.map((f, i) => (
              <button
                className="plot-cell"
                {...drag({ path: f.path }, 'heading')}
                key={f.path}
                title={title(f) + ' · ' + f.path + ' · Drag to reorder chapters'}
                aria-label={title(f)}
                aria-current={props.active === f}
                onClick={() => props.open(f)}
              >
                {compact ? (i % Math.ceil(24 / width) === 0 ? i + 1 : '') : title(f)}
              </button>
            ))}
          </div>
          {threadsOpen && (
            <>
              {arcs.map((arc) => {
                const rows = beats.filter((b) => arc.beats.some((m) => m.id === b.id))
                const color = markerColor(arc.color, theme)
                const closed = folded.includes(arc.id)
                return (
                  <div key={arc.id}>
                    <div className="plot-row plot-group" {...dragThread({ path: arc.name })}>
                      <div className="plot-label" style={{ borderLeft: '4px solid ' + color }}>
                        <button
                          aria-label={(closed ? 'Expand ' : 'Collapse ') + arc.title}
                          aria-expanded={!closed}
                          onClick={() =>
                            update({
                              folded: closed ? folded.filter((id) => id !== arc.id) : [...folded, arc.id],
                            })
                          }
                        >
                          {closed ? '▸' : '▾'}
                        </button>
                        <button
                          aria-label={'Edit ' + arc.title}
                          className="thread-title"
                          title="Click to edit or drag to reorder threads"
                          onClick={() => openThread(arc)}
                        >
                          {arc.title}
                        </button>
                        <button
                          disabled={props.busy}
                          aria-label={'Link beat to ' + arc.title}
                          onClick={() => show({ type: 'link', arc })}
                        >
                          ＋
                        </button>
                      </div>
                      {files.map((f, i) =>
                        rows.some((b) => b.chapter === i) ? (
                          <div className="plot-cell" {...column(f)} key={f.path}>
                            <div style={{ background: color, height: 5, borderRadius: 4 }} />
                          </div>
                        ) : (
                          creationCell(i, arc)
                        ),
                      )}
                    </div>
                    {!closed && rows.map((b) => bar(b, color, arc))}
                    {arc.beats
                      .filter((m) => !rows.some((b) => b.id === m.id))
                      .map((m) => (
                        <button key={m.id} onClick={() => show({ type: 'link', arc, id: m.id })}>
                          Missing beat {m.id} · Review
                        </button>
                      ))}
                  </div>
                )
              })}
              {!arcs.length && !!files.length && (
                <div className="plot-row">
                  <strong className="plot-label">New beat</strong>
                  {files.map((_, i) => creationCell(i))}
                </div>
              )}
              {unassigned.map((b) => bar(b, '#888888'))}
              {!arcs.length && !!files.length && (
                <p>Create a thread, then use ＋ beside its name to link a beat.</p>
              )}
            </>
          )}
          {props.indexWarning && <p role="status">{props.indexWarning}</p>}
          <TimelineEntities
            view={view}
            update={update}
            preferenceKey={props.preferenceKey}
            entities={props.entities}
            files={files}
          />
        </div>
      </div>
      {panel && dialog(panel)}
    </section>
  )
}
