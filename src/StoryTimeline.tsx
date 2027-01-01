import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type DragEvent } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { orderedFiles, title } from './Explorer'
import { Modal } from './Modal'
import { showMarkerDialog } from './beats'
import { caption, statuses, readAnnotation } from './annotations'
import { prepareThread, markerValue, type DraftBeat, beatFields, updateBeat, indexBeats, milestones, position, readThread, writeThread, type Beat, type Thread, type Threads } from './plotting'
import { TimelineEntities } from './TimelineEntities'
import type { EditorEntity, PlotChange, ThreadEdit, VaultFile } from './types/vault'
import { ThreadColor, markerColor, timelineTheme } from './ThreadColor'
import { loadMarkers, milestoneSymbol, MilestoneMarkers } from './MilestoneMarkers'
import './timeline.css'

export type TimelineProps = {
  preferenceKey: string
  entities: EditorEntity[]
  indexWarning: string
  nord: boolean
  dark: boolean
  expanded: boolean
  files: VaultFile[]
  active?: VaultFile
  busy: boolean
  open(file: VaultFile, beat?: Beat): void
  create?(): void
  refresh(): void
  save(change: PlotChange, done: (saved: VaultFile[]) => void, failed: (reason: string) => void): void
}
type Arc = Thread & { name: string }
type Move = { beat: Beat, start: number, end: number | null }
type Inspector = { type: 'inspect', beat: Beat } | { type: 'create', chapter: number, thread?: string }
type Panel = Inspector | { type: 'thread', arc?: Arc, rows: DraftBeat[] } | { type: 'link', arc: Arc, id?: string } | { type: 'move', move: Move }
const labelWidth = 208
const defaultWidth = 144
const heightLimit = () => Math.max(100, Math.floor(window.innerHeight * 0.48))
const zoomLevels = [24, 48, 72, 108, defaultWidth, 180, 216, 288]
export const initialView = {
  height: 250, zoom: defaultWidth as number | null, threadsOpen: true, folded: [] as string[],
  characters: true, places: true, heatmap: false, undo: undefined as PlotChange | undefined,
}
export type TimelineView = typeof initialView
export function StoryTimeline(props: TimelineProps & {
  detached?: boolean
  transfer(): void
  view: TimelineView
  update(patch: Partial<TimelineView>): void
}) {
  const { view, update } = props
  const { zoom, folded, threadsOpen, undo } = view
  const setZoom = (zoom: number | null) => update({ zoom })
  const { expanded } = props
  const theme = timelineTheme(props.nord, props.dark)
  const dragOrigin = useRef(0)
  const [limit, setLimit] = useState(heightLimit)
  const [source, setSource] = useState<Threads>()
  const [refresh, reload] = useState(0)
  const [error, report] = useState('')
  const [markers, setMarkers] = useState(loadMarkers)
  const [panel, setPanel] = useState<Panel>()
  function show(next?: Panel) {
    setPanel(next)
    if (next) report('')
  }
  const [drag, dragging] = useState<{ beat: Beat, edge: string, offset: number }>()
  const [preview, hover] = useState<Move>()
  useEffect(() => {
    if (!expanded) return
    let cancelled = false
    setSource(undefined)
    report('')
    invoke<Threads>('plot_files').then(value => { if (!cancelled) setSource(value) })
      .catch(reason => { if (!cancelled) report(String(reason)) })
    return () => { cancelled = true }
  }, [expanded, refresh])

  const files = useMemo(() => orderedFiles(props.files.filter(f => f.path.startsWith('Chapters/'))), [props.files])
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
  const width = zoom ?? Math.max(1, Math.floor(available / Math.max(1, files.length) * 64) / 64)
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
  const smaller = zoomLevels.filter(n => n < width).at(-1)
  const larger = zoomLevels.find(n => n > width)

  const { beats, errors, arcs } = useMemo(() => {
    const index = indexBeats(expanded ? files : [])
    const arcs: Arc[] = []
    for (const [name, text] of Object.entries(source ?? {})) {
      try {
        const thread = readThread(text)
        if (arcs.some(a => a.id === thread.id)) throw Error('Duplicate thread ID')
        arcs.push({ ...thread, name })
      } catch (e) { index.errors.push(name + ' — ' + String(e)) }
    }
    return { ...index, arcs }
  }, [source, files, expanded])

  // Marker offsets and chapter selectors belong to the snapshot that opened the form.
  useEffect(() => {
    setPanel(undefined)
    dragging(undefined)
    hover(undefined)
  }, [files])

  function commit(change: PlotChange, reverse = false) {
    props.save(change, saved => {
      const { threads, chapters } = change
      if (threads.length) {
        const next = { ...source }
        for (const thread of threads) {
          if (thread.body === null) delete next[thread.name]
          else next[thread.name] = thread.body
        }
        setSource(next)
      }
      update({ undo: reverse ? undefined : {
        threads: threads.map(({ name, before, body }) => ({ name, before: body, body: before })),
        chapters: chapters.map(c => ({ path: c.path, before: saved.find(f => f.path === c.path)!.body, body: c.before })),
      } })
      show(undefined)
      report('')
    }, report)
  }

  function edit(name: string, thread: Thread | null, chapters: PlotChange['chapters'] = []) {
    const before = source?.[name] ?? null
    const change: ThreadEdit = { name, before, body: thread && writeThread(thread, before ?? undefined) }
    commit({ chapters, threads: [change] })
  }

  function inspect(panel: Inspector, data: FormData) {
    const beat = panel.type === 'inspect' ? panel.beat : undefined
    const chapter = panel.type === 'create' ? panel.chapter : panel.beat.chapter
    const threads: ThreadEdit[] = []
    const id = beat?.id || crypto.randomUUID()
    for (const arc of arcs) {
      const choice = data.get('membership-' + arc.id)
      const previous = arc.beats.find(b => b.id === id)
      if (typeof choice !== 'string' || choice === (previous ? previous.milestone ?? '' : 'absent')) continue
      const links = arc.beats.filter(b => b.id !== id)
      if (choice !== 'absent') links.push({ ...previous, id, milestone: choice || undefined })
      const before = source![arc.name]
      threads.push({ name: arc.name, before, body: writeThread({ ...arc, beats: links }, before) })
    }
    const chapters = updateBeat(files[chapter], beat, id, String(data.get('label')).trim(),
      String(data.get('details')), String(data.get('status')))
    if (threads.length || chapters.length) commit({ chapters, threads })
    else show(undefined)
  }

  function moveTo(event: DragEvent, chapter: number) {
    if (!drag) return
    event.preventDefault()
    const { beat, edge } = drag
    const start = edge === 'end' ? beat.chapter : chapter - drag.offset
    const end = edge === 'end' ? chapter : !beat.stop ? null :
      edge === 'start' ? beat.stop.chapter : beat.stop.chapter + start - beat.chapter
    hover(!files[start] || (end !== null && (end < start || !files[end])) ? undefined : { beat, start, end })
  }

  function creationCell(chapter: number, thread?: Arc) {
    const file = files[chapter]
    const label = 'Create beat in ' + title(file) + (thread ? ' for ' + thread.title : '')
    return <button className="plot-cell plot-create" key={file.path} title={label} aria-label={label}
      disabled={props.busy || !source} aria-current={file === props.active}
      onClick={() => show({ type: 'create', chapter, thread: thread?.id })}>＋</button>
  }

  function bar(beat: Beat, color: string, arc?: Arc) {
    const milestone = arc?.beats.find(b => b.id === beat.id)?.milestone
    const symbol = milestone ? milestoneSymbol(markers, milestone) : ''
    const range = { beat, start: beat.chapter, end: beat.stop?.chapter ?? null }
    function handle(edge: string) {
      return { draggable: true, onDragStart(event: DragEvent) {
        event.stopPropagation()
        event.dataTransfer.setData('application/x-threadmark-beat', beat.id || 'point')
        const left = event.currentTarget.parentElement!.getBoundingClientRect().left
        const offset = edge === 'move' ? Math.floor((event.clientX - left + inset) / width) : 0
        dragging({ beat, edge, offset })
      }, onDragEnd() { dragging(undefined); hover(undefined) } }
    }
    return <div className="plot-row" key={beat.chapter + '-' + beat.from}>
      <div className="plot-label">
        {arc ? <button onClick={() => show({ type: 'link', arc, id: beat.id })}>{milestone ? caption(milestone.replace('-', ' ')) : 'Set milestone'}</button>
          : <small>Unassigned</small>}
        <button disabled={props.busy || !source} title="Inspect beat" aria-label={'Inspect ' + beat.label}
          onClick={() => show({ type: 'inspect', beat })}>✎</button>
        <button aria-label={'Move or resize ' + beat.label} onClick={() => show({ type: 'move', move: range })}>↔</button>
      </div>
      {files.map((file, i) => <div key={file.path} onDragOver={e => moveTo(e, i)}
        onDoubleClick={() => {
          if (!props.busy && source) show({ type: 'create', chapter: i, thread: arc?.id })
        }}
        aria-current={file === props.active} className={'plot-cell' + (preview?.beat === beat && preview.start <= i && (preview.end ?? preview.start) >= i ? ' destination' : '')} />)}
      <div className="plot-bar" style={{ left: labelWidth + inset + width * beat.chapter, width: width * ((beat.stop?.chapter ?? beat.chapter) - beat.chapter + 1) - 2 * inset,
        borderColor: color, background: 'color-mix(in srgb, ' + color + ' 18%, var(--paper))' }}>
        {!compact && beat.stop && <span title="Resize start" {...handle('start')}>┃</span>}
        <button {...handle('move')} title={[beat.label, beat.sceneName, milestone && caption(milestone.replace('-', ' ')), 'Open beat'].filter(Boolean).join(' · ')} onClick={() => props.open(files[beat.chapter], beat)}>
          {symbol && <b aria-hidden="true" style={{ color }}>{symbol} </b>}{beat.label}</button>
        {!compact && <span title="Resize end" {...handle('end')}>┃</span>}
      </div>
    </div>
  }

  function openThread(arc: Arc) {
    const rows = arc.beats.flatMap(({ id, milestone }) => {
      const beat = beats.find(b => b.id === id)
      return beat ? [{ id, milestone, beat, chapter: beat.chapter, label: beat.label, value: markerValue(beat.raw) }] : []
    })
    show({ type: 'thread', arc, rows })
  }

  function threadBeats(p: Extract<Panel, { type: 'thread' }>) {
    const { rows } = p
    function add(beat?: Beat) {
      const chapter = beat?.chapter ?? Math.max(0, files.findIndex(f => f.path === props.active?.path))
      const row = { id: beat?.id || crypto.randomUUID(), beat, chapter, label: beat?.label ?? '', value: beat ? markerValue(beat.raw) : '' }
      show({ ...p, rows: [...rows, row] })
    }
    function change(row: DraftBeat, patch: Partial<DraftBeat>) {
      setPanel({ ...p, rows: rows.map(r => r === row ? { ...r, ...patch } : r) })
    }
    function details(row: DraftBeat) {
      showMarkerDialog('beat', row.value, text => {
        change(row, { value: text, label: readAnnotation('beat', text)!.label })
      }, false, undefined, row.label)
    }
    return <section className="thread-beats" aria-label="Thread beats">
      <strong>Beats</strong>
      {rows.map((row, i) => <div className="thread-beat" key={row.id} role="group" aria-label={'Beat ' + (i + 1)}>
        <input aria-label="Beat label" placeholder="Beat label" required autoFocus={!row.beat}
          value={row.label} onChange={e => change(row, { label: e.target.value })} />
        <select aria-label="Milestone" value={row.milestone ?? ''} onChange={e => change(row, { milestone: e.target.value || undefined })}>
          <option value="">No milestone</option>
          {[...new Set([...milestones, ...(row.milestone ? [row.milestone] : [])])].map(m => <option key={m} value={m}>{caption(m.replace('-', ' '))}</option>)}
        </select>
        <button type="button" title="Edit beat details" aria-label={'Edit beat details: ' + (row.label || (i + 1))} onClick={() => details(row)}>✎</button>
        <button type="button" aria-label="Remove from list" onClick={() => show({ ...p, rows: rows.filter(r => r !== row) })}>×</button>
        {row.beat ? <small>{title(files[row.chapter])} · Shared edits apply to the manuscript</small> :
          <select aria-label="Chapter" value={row.chapter} onChange={e => change(row, { chapter: Number(e.target.value) })}>
            {files.map((file, index) => <option key={file.path} value={index}>{title(file)}</option>)}
          </select>}
      </div>)}
      <div className="thread-add">
        <button type="button" disabled={!files.length} onClick={() => add()}>+ Add beat</button>
        {!!beats.length && <select aria-label="Link existing beat" value="" onChange={e => add(beats[Number(e.target.value)])}>
          <option value="" disabled>Link existing beat…</option>
          {beats.map((beat, i) => !rows.some(r => r.beat === beat) &&
            <option key={i} value={i}>{title(files[beat.chapter])} · {beat.label}</option>)}
        </select>}
      </div>
      {!files.length && <small>Create a chapter to add beats.</small>}
    </section>
  }

  function dialog(p: Panel) {
    const close = () => show(undefined)
    const arc = 'arc' in p ? p.arc : undefined
    const fields = p.type === 'inspect' ? beatFields(p.beat) : { label: '', details: '', status: 'planned' }
    const options = files.map((f, i) => <option key={f.path} value={i}>{title(f)}</option>)
    const membership = p.type === 'link' && p.id ? p.arc.beats.find(b => b.id === p.id) : undefined
    return <Modal className="plot-dialog" onCancel={close}>
      <form onSubmit={event => {
        event.preventDefault()
        const data = new FormData(event.currentTarget)
        const field = (key: string) => String(data.get(key) ?? '').trim()
        try {
          if (p.type === 'inspect' || p.type === 'create') return inspect(p, data)
          if (p.type === 'thread') {
            const id = arc?.id ?? crypto.randomUUID()
            if (!field('title')) throw Error('Enter a title.')
            const draft = prepareThread(files, p.rows)
            // Keep unresolved links and custom membership fields when editing a thread.
            const links = arc?.beats.flatMap(link => {
              const row = draft.beats.find(b => b.id === link.id)
              if (row) return [{ ...link, ...row }]
              return beats.some(b => b.id === link.id) ? [] : [link]
            }) ?? []
            links.push(...draft.beats.filter(row => !arc?.beats.some(link => link.id === row.id)))
            edit(arc?.name ?? id + '.md', { id, title: field('title'), color: field('color'), beats: links }, draft.chapters)
          } else if (p.type === 'link') {
            const beat = beats[Number(field('beat'))]
            if (!p.id && !beat) throw Error('Choose a beat first.')
            const id = p.id || beat?.id || crypto.randomUUID()
            const chapters = (p.id || beat.id) ? [] : position(files, beat, id, beat.chapter, null)
            const links = p.arc.beats.filter(b => b.id !== id)
            links.push({ ...membership, id, milestone: field('milestone') || undefined })
            edit(p.arc.name, { ...p.arc, beats: links }, chapters)
          } else {
            const { beat } = p.move
            const end = field('end') === '' ? null : Number(field('end'))
            const chapters = position(files, beat, beat.id || crypto.randomUUID(), Number(field('start')), end)
            if (chapters.length) commit({ chapters, threads: [] })
            else close()
          }
        } catch (e) { report(String(e)) }
      }}>
        {p.type === 'inspect' || p.type === 'create' ? <>
          <strong>{p.type === 'create' ? 'New beat · ' + title(files[p.chapter]) : 'Beat inspector'}</strong>
          {p.type === 'create' && <small>Saved at the end of this chapter.</small>}
          <label>Beat label<input name="label" autoFocus defaultValue={fields.label} required /></label>
          <label>Description<textarea rows={4} name="details" defaultValue={fields.details} /></label>
          <label>Status<select name="status" defaultValue={fields.status}>
            {[...new Set([...statuses.beat, fields.status])].map(s => <option key={s} value={s}>{caption(s)}</option>)}
          </select></label>
          <fieldset><legend>Thread memberships</legend>
            {!arcs.length && <small>Create a thread to link this beat.</small>}
            {arcs.map(a => {
              const link = p.type === 'inspect' ? a.beats.find(b => b.id === p.beat.id) : undefined
              const selected = p.type === 'create' && p.thread === a.id
              return <label key={a.id}>{a.title}
                <select name={'membership-' + a.id} defaultValue={link ? link.milestone ?? '' : selected ? '' : 'absent'}>
                  <option value="absent">Not linked</option>
                  <option value="">Linked without milestone</option>
                  {[...new Set([...milestones, ...(link?.milestone ? [link.milestone] : [])])].map(m =>
                    <option key={m} value={m}>{caption(m.replace('-', ' '))}</option>)}
                </select>
              </label>
            })}
          </fieldset>
        </> : p.type === 'thread' ? <>
          <strong>{arc ? 'Edit thread' : 'New plot thread'}</strong>
          <label>Thread title<input name="title" required autoFocus defaultValue={arc?.title} /></label>
          <ThreadColor colors={theme.colors} current={arc?.color} used={arcs.map(a => a.color.toLowerCase())} />
          {threadBeats(p)}
          {arc && <button type="button" onClick={() => {
            if (confirm('Remove ' + arc.title + ' and its thread file? Manuscript beats will remain.')) edit(arc.name, null)
          }}>Remove thread</button>}
        </> : p.type === 'link' ? <>
          <strong>{p.arc.title}</strong>
          {membership ? <span>{beats.find(b => b.id === p.id)?.label ?? 'Missing beat ' + p.id}</span> :
            <label>Beat<select required name="beat" defaultValue="">
              <option value="" disabled>Choose an existing beat</option>
              {beats.map((b, i) => !p.arc.beats.some(m => m.id === b.id) &&
                <option key={i} value={i}>{title(files[b.chapter])} · {b.label}</option>)}
            </select></label>}
          <label>Milestone<select name="milestone" defaultValue={membership?.milestone ?? ''}>
            <option value="">None</option>
            {milestones.map(m => <option key={m} value={m}>{caption(m.replace('-', ' '))}</option>)}
          </select></label>
          {membership && <button disabled={props.busy} type="button" onClick={() => edit(p.arc.name, { ...p.arc, beats: p.arc.beats.filter(b => b.id !== p.id) })}>Unlink beat</button>}
        </> : p.type === 'move' && <>
          <strong>Move or resize · {p.move.beat.label}</strong>
          <label>Start chapter<select name="start" defaultValue={p.move.start}>{options}</select></label>
          <label>End chapter<select name="end" defaultValue={p.move.end ?? ''}><option value="">Point only</option>{options}</select></label>
          <small>Changes apply to every thread. Moved starts go to the beginning of a chapter and moved ends to the bottom. Prose stays in place.</small>
        </>}
        {error && <span role="alert">{error}</span>}
        {props.busy && <small>Waiting for manuscript changes to save…</small>}
        <div><button type="button" onClick={close}>Cancel</button> <button disabled={props.busy}>Save</button></div>
      </form>
    </Modal>
  }

  const unassigned = beats.filter(b => !arcs.some(a => a.beats.some(m => m.id === b.id)))
  if (!expanded) return null
  const size = Math.min(view.height, limit)
  const setHeight = (value: number) => update({ height: Math.max(100, Math.min(limit, Math.round(value))) })
  return <section id="plot" style={{ '--paper': theme.paper } as CSSProperties} aria-label="Story Timeline">
    {!props.detached && <div className="plot-edge" role="separator" tabIndex={0} aria-label="Timeline height"
      aria-orientation="horizontal" aria-valuemin={100} aria-valuemax={limit} aria-valuenow={size}
      onPointerDown={event => {
        if (event.button !== 0 || !event.isPrimary) return
        event.currentTarget.setPointerCapture(event.pointerId)
        dragOrigin.current = event.clientY + size
      }}
      onPointerMove={event => {
        if (event.currentTarget.hasPointerCapture(event.pointerId)) setHeight(dragOrigin.current - event.clientY)
      }}
      onKeyDown={event => {
        if (event.key === 'ArrowUp') setHeight(size + 16)
        else if (event.key === 'ArrowDown') setHeight(size - 16)
        else if (event.key === 'Home') setHeight(100)
        else if (event.key === 'End') setHeight(limit)
        else return
        event.preventDefault()
      }} />}
    <div className="plot-tools">
      <strong>Story Timeline</strong>
      <button onClick={props.transfer}>{props.detached ? 'Redock' : 'Detach'}</button>
      <button disabled={props.busy || !source} onClick={() => show({ type: 'thread', rows: [] })}>+ Thread</button>
      <button disabled={!props.create} onClick={props.create}>+ Beat</button>
      <MilestoneMarkers markers={markers} update={setMarkers} />
      <button disabled={!undo || props.busy} onClick={() => undo && commit(undo, true)}>Undo timeline edit</button>
      <button disabled={props.busy} onClick={() => { props.refresh(); reload(refresh + 1) }}>Reload</button>
      <div role="group" aria-label="Timeline zoom" className="plot-zoom">
        <button disabled={!smaller} aria-label="Zoom out" onClick={() => smaller && setZoom(smaller)}>−</button>
        <button aria-label="Reset timeline zoom" title="Reset to 100%" onClick={() => setZoom(defaultWidth)}>
          {Math.round(width / defaultWidth * 100)}%
        </button>
        <button disabled={!larger} aria-label="Zoom in" onClick={() => larger && setZoom(larger)}>+</button>
        <button aria-pressed={zoom === null} disabled={!files.length} onClick={() => setZoom(zoom === null ? defaultWidth : null)}>Fit manuscript</button>
      </div>
    </div>
    <div ref={scroll} className="plot-scroll" style={{ height: props.detached ? undefined : size }} onDrop={event => {
      event.preventDefault()
      if (drag && preview) show({ type: 'move', move: preview })
      hover(undefined)
      dragging(undefined)
    }}>
      {error && <p role="alert">{error}</p>}
      {preview && <div className="plot-preview">{preview.beat.label} · {title(files[preview.start])}{preview.end !== null && ' → ' + title(files[preview.end])}</div>}
      {errors.map((message, i) => <p role="alert" key={i}>{message}. Repair in Markdown and reload.</p>)}
      {!files.length && <p>Create a chapter to start plotting.</p>}
      <div className="plot-sheet" data-dragging={!!drag} data-compact={compact}
        style={{ width: labelWidth + width * files.length, '--chapter-width': width + 'px', '--label-width': labelWidth + 'px' } as CSSProperties}>
        <div className="plot-row plot-head"><button className="plot-label" aria-expanded={threadsOpen} onClick={() => update({ threadsOpen: !threadsOpen })}>
            {threadsOpen ? '▾' : '▸'} Plot threads
          </button>
          {files.map((f, i) => <button className="plot-cell" key={f.path} title={title(f) + ' · ' + f.path}
            aria-label={title(f)} aria-current={props.active === f} onClick={() => props.open(f)}>
            {compact ? (i % Math.ceil(24 / width) === 0 ? i + 1 : '') : title(f)}
          </button>)}
        </div>
        {threadsOpen && <>
          {arcs.map(arc => {
            const rows = beats.filter(b => arc.beats.some(m => m.id === b.id))
            const color = markerColor(arc.color, theme)
            const closed = folded.includes(arc.id)
            return <div key={arc.id}>
              <div className="plot-row plot-group">
                <div className="plot-label" style={{ borderLeft: '4px solid ' + color }}>
                  <button aria-label={(closed ? 'Expand ' : 'Collapse ') + arc.title} aria-expanded={!closed} onClick={() => update({ folded: closed ? folded.filter(id => id !== arc.id) : [...folded, arc.id] })}>{closed ? '▸' : '▾'}</button>
                  <button aria-label={'Edit ' + arc.title} className="thread-title" onClick={() => openThread(arc)}>{arc.title}</button>
                  <button disabled={props.busy} aria-label={'Link beat to ' + arc.title} onClick={() => show({ type: 'link', arc })}>＋</button>
                </div>
                {files.map((f, i) => rows.some(b => b.chapter <= i && (b.stop?.chapter ?? b.chapter) >= i)
                  ? <div className="plot-cell" key={f.path}><div style={{ background: color, height: 5, borderRadius: 4 }} /></div>
                  : creationCell(i, arc))}
              </div>
              {!closed && rows.map(b => bar(b, color, arc))}
              {arc.beats.filter(m => !rows.some(b => b.id === m.id)).map(m => <button key={m.id}
                onClick={() => show({ type: 'link', arc, id: m.id })}>Missing beat {m.id} · Review</button>)}
            </div>
          })}
          {!arcs.length && !!files.length && <div className="plot-row">
            <strong className="plot-label">New beat</strong>
            {files.map((_, i) => creationCell(i))}
          </div>}
          {unassigned.map(b => bar(b, '#888888'))}
          {!arcs.length && !!files.length && <p>Create a thread, then use ＋ beside its name to link a beat.</p>}
        </>}
        {props.indexWarning && <p role="status">{props.indexWarning}</p>}
        <TimelineEntities view={view} update={update} preferenceKey={props.preferenceKey} entities={props.entities} files={files} />
      </div>
    </div>
    {panel && dialog(panel)}
  </section>
}
