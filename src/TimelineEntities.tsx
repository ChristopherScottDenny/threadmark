import { useMemo, useState } from 'react'
import { title } from './Explorer'
import { propertyColor } from './PropertyList'
import type { EditorEntity, VaultFile } from './types/vault'

type Counts = { linked: number; detected: number }
type Chapter = Counts & { scenes: Map<number, Counts> }
type Row = { name: string; key: string; chapters: Map<string, Chapter>; total: number }

export function groupMentions(entities: EditorEntity[], files: VaultFile[]) {
  const paths = new Set(files.map((file) => file.path))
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

function automaticLimit(groups: ReturnType<typeof groupMentions>) {
  const totals: number[] = []
  for (const rows of Object.values(groups)) {
    for (const row of rows.values()) {
      for (const chapter of row.chapters.values()) totals.push(chapter.linked + chapter.detected)
    }
  }
  totals.sort((a, b) => a - b)
  return Math.max(5, totals[Math.ceil(totals.length * 0.9) - 1] ?? 10)
}

function heatBands(limit: number) {
  const starts = [1, Math.floor(limit / 5) + 1, Math.floor(limit / 2) + 1, limit]
  return starts
    .map((min, i) => {
      const end = starts[i + 1] - 1
      const label = min === limit ? min + '+' : min === end ? String(min) : min + '–' + end
      return { min, label, tint: [10, 21, 34, 48][i] }
    })
    .reverse()
}

type Bands = ReturnType<typeof heatBands>

function heatStyle(tint: number) {
  return { '--heat': tint + '%' } as React.CSSProperties
}

function MentionCell({
  bands,
  name,
  file,
  chapter,
}: {
  bands: Bands
  name: string
  file: VaultFile
  chapter?: Chapter
}) {
  if (!chapter) return <div className="plot-cell" />
  const scenes = Array.from(chapter.scenes, ([number, scene]) => 'Scene ' + number + ' · ' + counts(scene))
  const label = [name, title(file), counts(chapter), ...scenes].join(' — ')
  const band = bands.find((b) => chapter.linked + chapter.detected >= b.min)!
  return (
    <div
      className="plot-cell mention-cell"
      style={heatStyle(band.tint)}
      role="img"
      aria-label={label}
      title={label}
    >
      {!!chapter.linked && (
        <span>
          ●<b>{chapter.linked}</b>
        </span>
      )}
      {!!chapter.detected && (
        <span>
          ○<b>{chapter.detected}</b>
        </span>
      )}
    </div>
  )
}

type Visibility = {
  view: { characters: boolean; places: boolean; heatmap: boolean }
  update: (patch: Partial<Visibility['view']>) => void
}

function Section({
  bands,
  rows,
  field,
  files,
  view,
  update,
}: Visibility & {
  bands: Bands
  rows: Map<string, Row>
  field: 'characters' | 'places'
  files: VaultFile[]
}) {
  const open = view[field]
  const label = field === 'characters' ? 'Characters' : 'Places'
  return (
    <>
      <div className="plot-row mention-heading">
        <button className="plot-label" aria-expanded={open} onClick={() => update({ [field]: !open })}>
          {open ? '▾' : '▸'} {label} · {rows.size}
        </button>
      </div>
      {open &&
        Array.from(rows.values(), (row) => (
          <div className="plot-row mention-row" key={row.key} data-color={propertyColor(field, row.name)}>
            <div className="plot-label">
              <i />
              <span title={row.name}>{row.name}</span>
              <small>{row.total}</small>
            </div>
            {files.map((file) => (
              <MentionCell
                bands={bands}
                key={file.path}
                file={file}
                name={row.name}
                chapter={row.chapters.get(file.path)}
              />
            ))}
          </div>
        ))}
    </>
  )
}

export function TimelineEntities({
  preferenceKey,
  entities,
  files,
  view,
  update,
}: Visibility & { preferenceKey: string; entities: EditorEntity[]; files: VaultFile[] }) {
  const { heatmap } = view
  const groups = useMemo(() => groupMentions(entities, files), [entities, files])
  const key = 'threadmark.heatmap.' + preferenceKey
  const [manual, setManual] = useState(() => {
    const saved = Number(localStorage.getItem(key))
    return Number.isSafeInteger(saved) && saved >= 5 ? saved : null
  })
  const auto = useMemo(() => automaticLimit(groups), [groups])
  const limit = manual ?? auto
  const [initialLimit] = useState(limit)
  const maximum = Math.max(50, auto, initialLimit, limit)
  const bands = heatBands(limit)

  function adjust(value: number | null) {
    setManual(value)
    if (value === null) localStorage.removeItem(key)
    else localStorage.setItem(key, String(value))
  }

  return (
    <div className="mentions" data-heatmap={heatmap}>
      <div className="mention-key">
        <label>
          <input type="checkbox" checked={heatmap} onChange={(e) => update({ heatmap: e.target.checked })} />{' '}
          Appearance heatmap
        </label>
        {heatmap && (
          <div className="heat-controls">
            <label>
              Sensitivity <small>Low</small>
              <input
                type="range"
                aria-label="Heatmap sensitivity"
                min={0}
                max={maximum - 5}
                value={maximum - limit}
                aria-valuetext={`Darkest at ${limit} mentions`}
                onChange={(e) => adjust(maximum - e.target.valueAsNumber)}
              />
              <small>High</small>
            </label>
            <button aria-pressed={manual === null} onClick={() => adjust(null)}>
              Auto
            </button>
          </div>
        )}
        {heatmap && (
          <span className="heat-key">
            Mentions per chapter
            {bands
              .slice()
              .reverse()
              .map((b) => (
                <b key={b.min} style={heatStyle(b.tint)}>
                  {b.label}
                </b>
              ))}
          </span>
        )}
        <span>● Linked　○ Detected · A mention doesn’t establish presence.</span>
      </div>
      <Section
        view={view}
        update={update}
        bands={bands}
        rows={groups.person}
        field="characters"
        files={files}
      />
      <Section view={view} update={update} bands={bands} rows={groups.place} field="places" files={files} />
    </div>
  )
}
