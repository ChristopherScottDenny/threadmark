import { canEdit, useFrontmatter, WritingGoal } from './WritingGoal'
import { PropertyList } from './PropertyList'
import { CustomProperties } from './CustomProperties'
import { orderedFiles, title } from './Explorer'
import { nameKey, sheetNames, collisions } from './storySheets'
import { Annotations } from './AnnotationPanel'
import type { Marker } from './annotations'
import type { EditorHandle } from './EditorPane'
import { useMemo } from 'react'
import { isSeq, type Document } from 'yaml'
import type { EditorEntity, VaultFile } from './types/vault'
import { ChapterHealth } from './ChapterHealth'
import type { HealthPreferences } from './types/health'

type Path = (string | number)[]
export type InspectorTab = 'properties' | 'entities' | 'annotations' | 'checklist'
interface Props {
  health?: HealthPreferences
  settings: () => void
  open: (file: VaultFile) => void
  wpm?: number
  editor: React.RefObject<EditorHandle | null>
  markers: Marker[]
  tab: InspectorTab
  switchTab: (tab: InspectorTab) => void
  results: React.ReactNode
  entities: EditorEntity[]
  files: VaultFile[]
  file: VaultFile
  locked: Record<'characters' | 'places', Set<string>>
  draft: Document | null
  update: (value: Document | null) => void
  close: () => void
  busy: boolean
}

export function Properties({
  health,
  settings,
  wpm = 240,
  entities,
  files,
  editor,
  markers,
  tab,
  open,
  switchTab,
  results,
  file,
  draft,
  locked,
  update,
  close,
  busy,
}: Props) {
  const doc = useFrontmatter(file.frontmatter, draft)
  const chapter = file.path.startsWith('Chapters/')
  const first = useMemo(() => {
    if (chapter) return
    const name = nameKey(file.navigation.title ?? sheetNames(file)[0] ?? '')
    const entity = entities.find((item) => nameKey(item.name) === name)
    const paths = new Set(entity?.appearances?.map((hit) => hit.path))
    return orderedFiles(
      files.filter((entry) => entry.path.startsWith('Chapters/') && paths.has(entry.path)),
    )[0]
  }, [chapter, file, entities, files])
  function change(path: Path, value?: unknown) {
    const next = doc.clone()
    if (value === undefined) next.deleteIn(path)
    else next.setIn(path, typeof value === 'object' && value !== null ? next.createNode(value) : value)
    update(next)
  }

  function list(label: string, key: 'characters' | 'places' | 'tags') {
    const node = doc.get(key)
    const items = isSeq(node)
      ? node.items.map((_, i) => String(node.get(i)))
      : node == null
        ? []
        : [String(node)]
    return (
      <PropertyList
        locked={key === 'tags' ? undefined : locked[key]}
        field={key}
        label={label}
        items={items}
        update={(values) => {
          if (values.length || doc.has(key)) change([key], values.length ? values : undefined)
        }}
      />
    )
  }

  function field(label: string, key: string | Path, kind: 'text' | 'list' | 'long' = 'text') {
    const path = typeof key === 'string' ? [key] : key
    const node = doc.getIn(path)
    const value = isSeq(node) ? node.items.map((_, i) => node.get(i)).join('\n') : String(node ?? '')
    function edit(text: string) {
      if (!text) return change(path)
      change(path, kind === 'list' ? text.split('\n') : text)
    }
    return (
      <label data-field={path[0]}>
        {label}
        {kind === 'long' || kind === 'list' ? (
          <textarea
            rows={kind === 'long' ? 3 : 2}
            value={value}
            placeholder={kind === 'list' ? 'One per line' : undefined}
            onChange={(e) => edit(e.target.value)}
          />
        ) : (
          <input type={kind} value={value} onChange={(e) => edit(e.target.value)} />
        )}
      </label>
    )
  }

  return (
    <aside id="properties" aria-label="Document properties" inert={busy}>
      <div className="property-heading">
        {chapter ? (
          <div className="sidebar-tabs" role="group" aria-label="Chapter sidebar">
            <button aria-pressed={tab === 'properties'} onClick={() => switchTab('properties')}>
              Properties
            </button>
            <button aria-pressed={tab === 'entities'} onClick={() => switchTab('entities')}>
              Entities
            </button>
            <button aria-pressed={tab === 'annotations'} onClick={() => switchTab('annotations')}>
              Annotations
            </button>
            {health?.enabled && (
              <button aria-pressed={tab === 'checklist'} onClick={() => switchTab('checklist')}>
                Checklist
              </button>
            )}
          </div>
        ) : (
          <strong>Properties</strong>
        )}
        <button onClick={close} aria-label="Close properties">
          ×
        </button>
      </div>
      <small>{file.path}</small>
      {tab === 'checklist' && health?.enabled ? (
        canEdit(doc, chapter) ? (
          <ChapterHealth
            key={file.path}
            preferences={health}
            files={files}
            doc={doc}
            settings={settings}
            showProperties={() => switchTab('properties')}
          />
        ) : (
          <p>Edit the frontmatter in the Markdown file to review this chapter.</p>
        )
      ) : tab === 'entities' ? (
        results
      ) : tab === 'annotations' ? (
        <Annotations editor={editor} path={file.path} markers={markers} files={files} open={open} />
      ) : (
        <>
          {chapter && (
            <Annotations
              summary
              editor={editor}
              path={file.path}
              markers={markers}
              files={files}
              open={open}
            />
          )}
          {!canEdit(doc, chapter) ? (
            <p>This YAML structure can’t be edited here. Edit the frontmatter in the Markdown file.</p>
          ) : (
            <>
              {field('Title', 'title')}
              {chapter ? (
                <>
                  {health?.enabled && health.checks.includes('position') && (
                    <label data-field="position">
                      Position
                      <input
                        type="number"
                        step="1"
                        value={String(doc.get('position') ?? '')}
                        onChange={(e) => {
                          const value = e.target.value
                          if (!value) change(['position'])
                          else if (/^-?\d+$/.test(value)) change(['position'], BigInt(value))
                        }}
                      />
                    </label>
                  )}
                  <label data-field="status">
                    Status
                    <input
                      list="chapter-status"
                      placeholder="Unspecified"
                      value={String(doc.get('status') ?? '')}
                      onChange={(e) => change(['status'], e.target.value || undefined)}
                    />
                  </label>
                  <datalist id="chapter-status">
                    {['outline', 'draft', 'revising', 'edited', 'final'].map((value) => (
                      <option key={value} value={value} />
                    ))}
                  </datalist>
                  {field('Summary', 'summary', 'long')}
                  <details open data-field="writing_goals">
                    <summary>Writing goals</summary>
                    <WritingGoal doc={doc} wpm={wpm} update={update} id="goal-target" />
                  </details>
                  <details>
                    <summary>Story details</summary>
                    {field('Point of view', 'pov')}
                    {field('Location', 'location')}
                    {list('Characters', 'characters')}
                    {list('Places', 'places')}
                  </details>
                </>
              ) : (
                <>
                  <label>
                    Type
                    <select
                      value={String(doc.get('type') ?? '')}
                      onChange={(e) => change(['type'], e.target.value || undefined)}
                    >
                      <option value="">Unspecified</option>
                      {['person', 'place', 'organization', 'event', 'object', 'concept', 'unknown'].map(
                        (type) => (
                          <option key={type}>{type}</option>
                        ),
                      )}
                    </select>
                  </label>
                  {field('Summary', 'summary', 'long')}
                  {field('Aliases', 'aliases', 'list')}
                  <small>
                    Title sets the canonical name. Keep the old title as an alias to preserve existing links.
                  </small>
                  {collisions(files, file, doc).map((other) => (
                    <p role="alert" key={other.path}>
                      Name or alias also used by {other.path}. Shared names can be ambiguous.
                    </p>
                  ))}
                  {field('First appearance', 'first_appearance')}
                  {first && !doc.get('first_appearance') && (
                    <small>First indexed appearance · {title(first)}</small>
                  )}
                </>
              )}
              {list('Tags', 'tags')}
              <CustomProperties files={files} doc={doc} change={change} />
            </>
          )}
          {draft && <button onClick={() => update(null)}>Reset properties</button>}
        </>
      )}
    </aside>
  )
}
