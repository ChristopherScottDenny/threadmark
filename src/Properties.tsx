import { PropertyList } from './PropertyList'
import { CustomProperties } from './CustomProperties'
import { orderedFiles, title } from './Explorer'
import { nameKey, sheetNames, collisions } from './storySheets'
import { closeHistory } from '@milkdown/kit/prose/history'
import { NodeSelection } from '@milkdown/kit/prose/state'
import { insertBeat, editBeat } from './beats'
import type { EditorHandle } from './EditorPane'
import { useMemo, useState } from 'react'
import { isMap, isSeq, parseDocument, type Document } from 'yaml'
import type { EditorEntity, VaultFile } from './types/vault'

type Path = (string | number)[]
interface Props {
  wpm?: number
  editor: React.RefObject<EditorHandle | null>
  markers: { pos: number, value: string }[]
  showEntities: boolean
  switchTab: (entities: boolean) => void
  results: React.ReactNode
  entities: EditorEntity[]
  files: VaultFile[]
  file: VaultFile
  draft: Document | null
  update: (value: Document | null) => void
  close: () => void
  busy: boolean
}

export function Properties({ wpm = 240, entities, files, editor, markers, showEntities, switchTab, results, file, draft, update, close, busy }: Props) {
  const original = useMemo(() => {
    const parsed: Document = parseDocument(file.frontmatter ?? '', { intAsBigInt: true })
    if (!parsed.contents) parsed.contents = parsed.createNode({})
    return parsed
  }, [file.frontmatter])
  const doc = draft ?? original
  const chapter = file.path.startsWith('Chapters/')
  const first = useMemo(() => {
    if (chapter) return
    const name = nameKey(file.navigation.title ?? sheetNames(file)[0] ?? '')
    const entity = entities.find(item => nameKey(item.name) === name)
    const paths = new Set(entity?.appearances?.map(hit => hit.path))
    return orderedFiles(files.filter(entry => entry.path.startsWith('Chapters/') && paths.has(entry.path)))[0]
  }, [chapter, file, entities, files])
  const goals = doc.get('writing_goals', true)
  const unsupported = doc.errors.length || doc.warnings.length || !isMap(doc.contents)
    || (chapter && goals && !isMap(goals))
  const [emptyUnit, setEmptyUnit] = useState('words')
  const unit = doc.hasIn(['writing_goals', 'words']) ? 'words'
    : doc.hasIn(['writing_goals', 'reading_time_seconds']) ? 'reading_time_seconds' : emptyUnit

  function switchUnit(next: string) {
    setEmptyUnit(next)
    const value = doc.getIn(['writing_goals', unit])
    if (value == null) return
    const converted = Number(value) * (next === 'words' ? wpm / 60 : 60 / wpm)
    change(['writing_goals', next], Math.max(1, Math.round(converted)))
  }

  function change(path: Path, value?: unknown) {
    const next = doc.clone()
    if (path[0] === 'writing_goals' && isMap(goals)) {
      next.deleteIn(['writing_goals', path[1] === 'words' ? 'reading_time_seconds' : 'words'])
    }
    if (value === undefined) {
      next.deleteIn(path)
      const targets = next.get('writing_goals', true)
      if (path[0] === 'writing_goals' && isMap(targets) && !targets.items.length) next.delete('writing_goals')
    }
    else next.setIn(path, typeof value === 'object' && value !== null ? next.createNode(value) : value)
    update(next)
  }

  function list(label: string, key: 'characters' | 'places' | 'tags') {
    const node = doc.get(key)
    const items = isSeq(node) ? node.items.map((_, i) => String(node.get(i))) : node == null ? [] : [String(node)]
    return <PropertyList field={key} label={label} items={items}
      update={values => { if (values.length || doc.has(key)) change([key], values.length ? values : undefined) }} />
  }

  function field(label: string, key: string | Path, kind: 'text' | 'number' | 'list' | 'long' = 'text') {
    const path = typeof key === 'string' ? [key] : key
    const node = doc.getIn(path)
    const value = isSeq(node) ? node.items.map((_, i) => node.get(i)).join('\n') : String(node ?? '')
    function edit(text: string) {
      if (!text) return change(path)
      if (kind === 'number') return change(path, /^-?\d+$/.test(text) ? BigInt(text) : Number(text))
      change(path, kind === 'list' ? text.split('\n') : text)
    }
    return <label>{label}
      {kind === 'long' || kind === 'list'
        ? <textarea rows={kind === 'long' ? 3 : 2} value={value}
            placeholder={kind === 'list' ? 'One per line' : undefined} onChange={e => edit(e.target.value)} />
        : <input id={path[0] === 'writing_goals' ? 'goal-target' : undefined} type={kind} min={kind === 'number' ? 1 : undefined} value={value} onChange={e => edit(e.target.value)} />}
    </label>
  }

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
    {chapter && <details className="beat-list">
      <summary>Beats ({markers.length})</summary>
      <ol>
        {markers.map(({ pos, value }, index) => {
          const [label, ...notes] = value.split(' | ')
          return <li key={pos}>
            <button className="beat-jump" title={value} onClick={() => accessBeat(pos, value, 'jump')}>
              <span aria-hidden="true">{index + 1}</span>
              <span>{label}{notes.length > 0 && <small>{notes.join(' | ')}</small>}</span>
            </button>
            <button aria-label={`Edit beat ${label}`} title="Edit beat" onClick={() => accessBeat(pos, value, 'edit')}>
              <svg width="15" height="15" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" aria-hidden="true">
                <path d="m3 13 11-11 4 4L7 17l-5 1z M11 5l4 4" />
              </svg>
            </button>
            <button aria-label={`Remove beat ${label}`} title="Remove beat" onClick={() => accessBeat(pos, value, 'remove')}>×</button>
          </li>
        })}
      </ol>
      <button className="beat-add" onClick={() => { if (editor.current) insertBeat(editor.current.view) }}>Add beat</button>
    </details>}
    {unsupported ? <p>This YAML structure can’t be edited here. Edit the frontmatter in the Markdown file.</p> : <>
      {field('Title', 'title')}
      {chapter ? <>
        <label>Status<input list="chapter-status" placeholder="Unspecified" value={String(doc.get('status') ?? '')}
          onChange={e => change(['status'], e.target.value || undefined)} /></label>
        <datalist id="chapter-status">
          {['outline', 'draft', 'revising', 'edited', 'final'].map(value => <option key={value} value={value} />)}
        </datalist>
        {field('Summary', 'summary', 'long')}
        <details open><summary>Writing goals</summary>
          <label>Goal type<select value={unit} onChange={e => switchUnit(e.target.value)}>
            <option value="words">Words</option>
            <option value="reading_time_seconds">Reading time</option>
          </select></label>
          {field(unit === 'words' ? 'Word target' : 'Reading time (seconds)', ['writing_goals', unit], 'number')}
        </details>
        <details><summary>Story details</summary>
          {field('Point of view', 'pov')}
          {field('Location', 'location')}
          {list('Characters', 'characters')}
          {list('Places', 'places')}
        </details>
      </> : <>
        <label>Type<select value={String(doc.get('type') ?? '')}
          onChange={e => change(['type'], e.target.value || undefined)}>
          <option value="">Unspecified</option>
          {['person', 'place', 'organization', 'event', 'object', 'concept', 'unknown'].map(type =>
            <option key={type}>{type}</option>)}
        </select></label>
        {field('Summary', 'summary', 'long')}
        {field('Aliases', 'aliases', 'list')}
        <small>Title sets the canonical name. Keep the old title as an alias to preserve existing links.</small>
        {collisions(files, file, doc).map(other => <p role="alert" key={other.path}>
          Name or alias also used by {other.path}. Shared names can be ambiguous.
        </p>)}
        {field('First appearance', 'first_appearance')}
        {first && !doc.get('first_appearance') && <small>First indexed appearance · {title(first)}</small>}
      </>}
      {list('Tags', 'tags')}
      <CustomProperties files={files} doc={doc} change={change} />
    </>}
    {draft && <button onClick={() => update(null)}>Reset properties</button>}
    </>}
  </aside>
}
