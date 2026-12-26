import { collisions } from './storySheets'
import { closeHistory } from '@milkdown/kit/prose/history'
import { NodeSelection } from '@milkdown/kit/prose/state'
import { insertBeat, editBeat } from './beats'
import type { EditorHandle } from './EditorPane'
import { useMemo } from 'react'
import { isMap, isSeq, parseDocument, type Document } from 'yaml'
import type { VaultFile } from './types/vault'

type Path = (string | number)[]
interface Props {
  editor: React.RefObject<EditorHandle | null>
  markers: { pos: number, value: string }[]
  showEntities: boolean
  switchTab: (entities: boolean) => void
  results: React.ReactNode
  files: VaultFile[]
  file: VaultFile
  draft: Document | null
  update: (value: Document | null) => void
  close: () => void
  busy: boolean
}

export function Properties({ files, editor, markers, showEntities, switchTab, results, file, draft, update, close, busy }: Props) {
  const original = useMemo(() => {
    const parsed: Document = parseDocument(file.frontmatter ?? '', { intAsBigInt: true })
    if (!parsed.contents) parsed.contents = parsed.createNode({})
    return parsed
  }, [file.frontmatter])
  const doc = draft ?? original
  const chapter = file.path.startsWith('Chapters/')
  const beats = doc.get('beats', true)
  const goals = doc.get('writing_goals', true)
  const unsupported = doc.errors.length || doc.warnings.length || !isMap(doc.contents)
    || (chapter && ((beats && !isSeq(beats)) || (goals && !isMap(goals))
      || (isSeq(beats) && beats.items.some(item => !isMap(item)))))

  function change(path: Path, value?: unknown) {
    const next = doc.clone()
    if (value === undefined) {
      next.deleteIn(path)
      if (path[0] === 'beats' && size === 1) next.delete('beats')
      const targets = next.get('writing_goals', true)
      if (path[0] === 'writing_goals' && isMap(targets) && !targets.items.length) next.delete('writing_goals')
    }
    else next.setIn(path, typeof value === 'object' && value !== null ? next.createNode(value) : value)
    update(next)
  }

  function field(label: string, key: string | Path, kind: 'text' | 'number' | 'list' | 'long' = 'text') {
    const path = typeof key === 'string' ? [key] : key
    const node = doc.getIn(path)
    const value = isSeq(node) ? node.items.map((_, i) => node.get(i)).join('\n') : String(node ?? '')
    function edit(text: string) {
      if (!text && path[0] !== 'beats') return change(path)
      if (kind === 'number') return change(path, text === '' ? null : /^-?\d+$/.test(text) ? BigInt(text) : Number(text))
      change(path, kind === 'list' ? text.split('\n') : text)
    }
    return <label>{label}
      {kind === 'long' || kind === 'list'
        ? <textarea rows={kind === 'long' ? 3 : 2} value={value}
            placeholder={kind === 'list' ? 'One per line' : undefined} onChange={e => edit(e.target.value)} />
        : <input id={path[0] === 'writing_goals' && path[1] === 'words' ? 'word-target' : undefined} type={kind} min={kind === 'number' ? 1 : undefined} value={value} onChange={e => edit(e.target.value)} />}
    </label>
  }

  const size = isSeq(beats) ? beats.items.length : 0
  function accessBeat(pos: number, value: string, action: 'jump' | 'edit' | 'remove') {
    const view = editor.current?.view
    if (!view || view.state.doc.nodeAt(pos)?.attrs.value !== value) return
    const { tr, doc } = view.state
    if (action === 'edit') return editBeat(view, pos, value)
    if (action === 'remove') closeHistory(tr).delete(pos, pos + 1)
    else tr.setSelection(NodeSelection.create(doc, pos))
    view.dispatch(tr.scrollIntoView())
    view.focus()
  }

  return <aside id="properties" aria-label="Document properties" inert={busy}>
    <div className="property-heading">
      {chapter ? <div className="sidebar-tabs" role="group" aria-label="Chapter sidebar">
        <button aria-pressed={!showEntities} onClick={() => switchTab(false)}>Properties</button>
        <button aria-pressed={showEntities} onClick={() => switchTab(true)}>Entities</button>
      </div> : <strong>Properties</strong>}
      <button onClick={close} aria-label="Close properties">×</button></div>
    <small>{file.path}</small>
    {showEntities ? results : <>
    {chapter && <details><summary>Beats ({markers.length})</summary>
      {markers.map(({ pos, value }) => <fieldset key={pos}>
        <button onClick={() => accessBeat(pos, value, 'jump')}>{value}</button>
        <button onClick={() => accessBeat(pos, value, 'edit')}>Edit beat</button>
        <button onClick={() => accessBeat(pos, value, 'remove')}>Remove beat</button>
      </fieldset>)}
      <button onClick={() => { if (editor.current) insertBeat(editor.current.view) }}>Add beat</button>
    </details>}
    {unsupported ? <p>This YAML structure can’t be edited here. Edit the frontmatter in the Markdown file.</p> : <>
      {field('Title', 'title')}
      {field('ID', 'id')}
      {chapter ? <>
        {field('Position', 'position', 'number')}
        {field('Summary', 'summary', 'long')}
        <details open><summary>Writing goals</summary>
          {field('Word target', ['writing_goals', 'words'], 'number')}
          {field('Reading time (seconds)', ['writing_goals', 'reading_time_seconds'], 'number')}
        </details>
        <details><summary>Story details</summary>
          {field('Point of view', 'pov')}
          {field('Location', 'location')}
          {field('Characters', 'characters', 'list')}
          {field('Places', 'places', 'list')}
        </details>
        {size > 0 && <details><summary>Legacy beats ({size})</summary>
          {Array.from({length: size}, (_, i) => <fieldset key={i}>
            <legend>Beat {i + 1}</legend>
            {field('Beat ID', ['beats', i, 'id'])}
            {field('Beat title', ['beats', i, 'title'])}
            {field('Description', ['beats', i, 'description'], 'long')}
            {field('Beat position', ['beats', i, 'position'], 'number')}
            {field('Status', ['beats', i, 'status'])}
            <button onClick={() => change(['beats', i])}>Remove beat</button>
          </fieldset>)}
        </details>}
      </> : <>
        <label>Type<select value={String(doc.get('type') ?? '')}
          onChange={e => change(['type'], e.target.value || undefined)}>
          <option value="">Unspecified</option>
          {['person', 'place', 'organization', 'event', 'object', 'concept', 'unknown'].map(type =>
            <option key={type}>{type}</option>)}
        </select></label>
        {field('Aliases', 'aliases', 'list')}
        <small>Title sets the canonical name. Keep the old title as an alias to preserve existing links.</small>
        {collisions(files, file, doc).map(other => <p role="alert" key={other.path}>
          Name or alias also used by {other.path}. Shared names can be ambiguous.
        </p>)}
        {field('First appearance', 'first_appearance')}
      </>}
      {field('Tags', 'tags', 'list')}
    </>}
    {draft && <button onClick={() => update(null)}>Reset properties</button>}
    </>}
  </aside>
}
