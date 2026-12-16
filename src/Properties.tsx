import { useMemo } from 'react'
import { isMap, isSeq, parseDocument, type Document } from 'yaml'
import type { VaultFile } from './types/vault'

type Path = (string | number)[]
interface Props {
  showEntities: boolean
  switchTab: (entities: boolean) => void
  results: React.ReactNode
  file: VaultFile
  draft: Document | null
  update: (value: Document | null) => void
  close: () => void
  busy: boolean
}

export function Properties({ showEntities, switchTab, results, file, draft, update, close, busy }: Props) {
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
        : <input type={kind} min={kind === 'number' ? 1 : undefined} value={value} onChange={e => edit(e.target.value)} />}
    </label>
  }

  const size = isSeq(beats) ? beats.items.length : 0
  function addBeat() {
    let n = size + 1
    const ids = new Set(Array.from({ length: size }, (_, i) => doc.getIn(['beats', i, 'id'])))
    while (ids.has('beat-' + String(n).padStart(3, '0'))) n++
    change(['beats', size], { id: 'beat-' + String(n).padStart(3, '0'), title: '', description: '', position: size + 1, status: 'planned' })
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
        <details><summary>Beats ({size})</summary>
          {Array.from({length: size}, (_, i) => <fieldset key={i}>
            <legend>Beat {i + 1}</legend>
            {field('Beat ID', ['beats', i, 'id'])}
            {field('Beat title', ['beats', i, 'title'])}
            {field('Description', ['beats', i, 'description'], 'long')}
            {field('Beat position', ['beats', i, 'position'], 'number')}
            {field('Status', ['beats', i, 'status'])}
            <button onClick={() => change(['beats', i])}>Remove beat</button>
          </fieldset>)}
          <button onClick={addBeat}>Add beat</button>
        </details>
      </> : <>
        <label>Type<select value={String(doc.get('type') ?? '')}
          onChange={e => change(['type'], e.target.value || undefined)}>
          <option value="">Unspecified</option>
          {['person', 'place', 'organization', 'event', 'object', 'concept', 'unknown'].map(type =>
            <option key={type}>{type}</option>)}
        </select></label>
        {field('Aliases', 'aliases', 'list')}
        {field('First appearance', 'first_appearance')}
      </>}
      {field('Tags', 'tags', 'list')}
    </>}
    {draft && <button onClick={() => update(null)}>Reset properties</button>}
    </>}
  </aside>
}
