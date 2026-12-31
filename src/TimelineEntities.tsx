import { useMemo, useState } from 'react'
import { title } from './Explorer'
import { propertyColor } from './PropertyList'
import type { EditorEntity, VaultFile } from './types/vault'

type Counts = { linked: number, detected: number }
type Chapter = Counts & { scenes: Map<number, Counts> }
type Row = { name: string, key: string, chapters: Map<string, Chapter>, total: number }

export function groupMentions(entities: EditorEntity[], files: VaultFile[]) {
  const paths = new Set(files.map(file => file.path))
  const groups = { person: new Map<string, Row>(), place: new Map<string, Row>() }
  for (const { kind, name, key, appearances } of entities) {
    if (kind !== 'person' && kind !== 'place') continue
    // Saved prose appearances include wikilinks. Backlinks would count them twice.
    for (const hit of appearances ?? []) {
      if (!paths.has(hit.path)) continue
      let row = groups[kind].get(key)
      if (!row) {
        row = { name, key, chapters: new Map(), total: 0 }
        groups[kind].set(key, row)
      }
      let chapter = row.chapters.get(hit.path)
      if (!chapter) {
        chapter = { linked: 0, detected: 0, scenes: new Map() }
        row.chapters.set(hit.path, chapter)
      }
      const scene = chapter.scenes.get(hit.scene) ?? { linked: 0, detected: 0 }
      const type = hit.linked ? 'linked' : 'detected'
      scene[type]++
      chapter.scenes.set(hit.scene, scene)
      chapter[type]++
      row.total++
    }
  }
  return groups
}

function counts({ linked, detected }: Counts) {
  return [linked && linked + ' linked', detected && detected + ' detected'].filter(Boolean).join(', ')
}

function MentionCell({ name, file, chapter }: { name: string, file: VaultFile, chapter?: Chapter }) {
  if (!chapter) return <div className="plot-cell" />
  const scenes = Array.from(chapter.scenes, ([number, scene]) => 'Scene ' + number + ' · ' + counts(scene))
  const label = [name, title(file), counts(chapter), ...scenes].join(' — ')
  return <div className="plot-cell mention-cell" role="img" aria-label={label} title={label}>
    {!!chapter.linked && <span>●<b>{chapter.linked}</b></span>}
    {!!chapter.detected && <span>○<b>{chapter.detected}</b></span>}
  </div>
}

function Section({ rows, field, files }: { rows: Map<string, Row>, field: 'characters' | 'places', files: VaultFile[] }) {
  const [open, setOpen] = useState(true)
  const label = field === 'characters' ? 'Characters' : 'Places'
  return <>
    <div className="plot-row mention-heading">
      <button className="plot-label" aria-expanded={open} onClick={() => setOpen(!open)}>
        {open ? '▾' : '▸'} {label} · {rows.size}
      </button>
    </div>
    {open && Array.from(rows.values(), row => <div className="plot-row mention-row" key={row.key}
      data-color={propertyColor(field, row.name)}>
      <div className="plot-label"><i /><span title={row.name}>{row.name}</span><small>{row.total}</small></div>
      {files.map(file => <MentionCell key={file.path} file={file} name={row.name} chapter={row.chapters.get(file.path)} />)}
    </div>)}
  </>
}

export function TimelineEntities({ entities, files }: { entities: EditorEntity[], files: VaultFile[] }) {
  const groups = useMemo(() => groupMentions(entities, files), [entities, files])
  return <>
    <div className="mention-key">● Linked　○ Detected · A mention doesn’t establish presence.</div>
    <Section rows={groups.person} field="characters" files={files} />
    <Section rows={groups.place} field="places" files={files} />
  </>
}
