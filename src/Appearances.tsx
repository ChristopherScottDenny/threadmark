import { useState } from 'react'
import { TextSelection } from '@milkdown/kit/prose/state'
import type { EditorHandle } from './EditorPane'
import { title } from './Explorer'
import { nameKey, sheetNames } from './storySheets'
import type { Appearance, EditorEntity, VaultFile } from './types/vault'

export function Appearances({ files, entities, loading, go }: {
  files: VaultFile[]
  entities: EditorEntity[]
  loading: boolean
  go: (file: VaultFile, hit?: Appearance) => void
}) {
  const [expanded, setExpanded] = useState<Set<string>>(new Set())
  const [search, setSearch] = useState('')
  const visible = entities.filter(entity => entity.appearances?.length &&
    [entity.name, ...entity.aliases].some(name => nameKey(name).includes(nameKey(search))))
  return <section className="appearances" aria-label="Saved appearances">
    <h3>Saved appearances</h3>
    <small>Across saved chapters. Unsaved edits appear in chapter analysis.</small>
    <input type="search" aria-label="Filter appearances" placeholder="Name or alias"
      value={search} onChange={event => setSearch(event.target.value)} />
    {loading ? <p role="status">Loading appearances…</p> :
      !visible.length && <p>{search ? 'No matching names.' : 'No saved appearances yet.'}</p>}
    {visible.map(entity => <details key={entity.key} open={expanded.has(entity.key)} onToggle={event => {
      const open = event.currentTarget.open
      setExpanded(previous => {
        const next = new Set(previous)
        if (open) next.add(entity.key)
        else next.delete(entity.key)
        return next
      })
    }}>
      <summary>{entity.name} · {entity.appearances.length}</summary>
      {expanded.has(entity.key) && <Occurrences entity={entity} files={files} go={go} />}
    </details>)}
  </section>
}

function Occurrences({ entity, files, go }: {
  entity: EditorEntity
  files: VaultFile[]
  go: (file: VaultFile, hit?: Appearance) => void
}) {
  const sheet = files.find(file => file.path.startsWith('StoryBible/') &&
    nameKey(file.navigation.title ?? sheetNames(file)[0] ?? '') === entity.key)
  const chapters = new Map<string, Map<number, Appearance[]>>()
  for (const hit of entity.appearances) {
    const scenes = chapters.get(hit.path) ?? new Map<number, Appearance[]>()
    chapters.set(hit.path, scenes)
    const group = scenes.get(hit.scene) ?? []
    group.push(hit)
    scenes.set(hit.scene, group)
  }
  return <>
    {sheet && <button onClick={() => go(sheet)}>Open sheet</button>}
    {files.filter(file => chapters.has(file.path)).sort((a,b) =>
      (a.navigation.position ?? Infinity) - (b.navigation.position ?? Infinity)).map(file =>
      <section key={file.path}>
        <h4>{title(file)}</h4>
        {Array.from(chapters.get(file.path)!, ([scene, hits]) => <div key={scene}>
          <small>Scene {scene} · {hits.length}</small>
          {hits.map((hit,i) => <button key={i} onClick={() => go(file, hit)}>
            <small>{hit.linked ? 'Linked' : 'Detected'} · Line {hit.line}</small>
            {hit.excerpt}
          </button>)}
        </div>)}
      </section>)}
  </>
}

// Source line numbers include syntax that the editor hides. Match the same
// occurrence within the rendered scene, skipping links and code for plain hits.
export function jumpToAppearance(editor: EditorHandle, hit: Appearance) {
  const { view } = editor
  const { doc, tr } = view.state
  let scene = 1
  let skip = hit.ordinal
  let start = -1
  doc.descendants((node, pos, parent) => {
    if (start >= 0) return false
    if (parent === doc && node.type.name === 'hr') scene++
    if (!node.isTextblock) return true
    if (scene !== hit.scene || node.type.spec.code) return false
    const text = node.textBetween(0, node.content.size, '', '\n')
    const links = [...text.matchAll(/\[\[[^\n]*?\]\]/g)]
    for (let i = text.indexOf(hit.text); i >= 0; i = text.indexOf(hit.text, i + hit.text.length)) {
      if (!hit.linked && (links.some(link => i >= link.index && i < link.index + link[0].length) ||
        /[\p{L}\p{N}]/u.test(text[i-1] ?? '') || /[\p{L}\p{N}]/u.test(text[i + hit.text.length] ?? ''))) continue
      const marks = node.resolve(i).nodeAfter?.marks ?? []
      if (marks.some(mark => mark.type.spec.code || ['inlineCode', 'inline_code', 'link'].includes(mark.type.name))) continue
      if (skip-- === 0) { start = pos + 1 + i; break }
    }
    return false
  })
  if (start < 0) return
  view.dispatch(tr.setSelection(TextSelection.create(doc, start, start + hit.text.length)).scrollIntoView())
  view.focus()
}
