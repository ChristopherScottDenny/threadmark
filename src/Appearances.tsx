import type { useAnalysis } from './Entities'
import type { useVaultLinks } from './VaultLinks'
import { propertyColor } from './PropertyList'
import { insertEntityLink, proseMentions, type EntityTarget } from './entityLinks'
import { useMemo, useState, type RefObject } from 'react'
import { TextSelection } from '@milkdown/kit/prose/state'
import type { EditorHandle } from './EditorPane'
import { title } from './Explorer'
import { nameKey, sheetNames } from './storySheets'
import type { Appearance, Backlink, EditorEntity, Finding, VaultFile } from './types/vault'

// Source line numbers include syntax that the editor hides. Match the same
// occurrence within the rendered scene, skipping links and code for plain hits.
function appearancePosition(editor: EditorHandle, hit: Appearance) {
  const { view } = editor
  const { doc } = view.state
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
      if (
        !hit.linked &&
        (links.some((link) => i >= link.index && i < link.index + link[0].length) ||
          /[\p{L}\p{N}]/u.test(text[i - 1] ?? '') ||
          /[\p{L}\p{N}]/u.test(text[i + hit.text.length] ?? ''))
      )
        continue
      const marks = node.resolve(i).nodeAfter?.marks ?? []
      if (
        marks.some(
          (mark) => mark.type.spec.code || ['inlineCode', 'inline_code', 'link'].includes(mark.type.name),
        )
      )
        continue
      if (skip-- === 0) {
        start = pos + 1 + i
        break
      }
    }
    return false
  })
  return start
}

export function jumpToAppearance(editor: EditorHandle, hit: Appearance) {
  const start = appearancePosition(editor, hit)
  if (start < 0) return
  const { view } = editor
  const { doc, tr } = view.state
  view.dispatch(tr.setSelection(TextSelection.create(doc, start, start + hit.text.length)).scrollIntoView())
  view.focus()
}

interface Props {
  catalog: ReturnType<typeof useVaultLinks>
  analysis: ReturnType<typeof useAnalysis>
  current: VaultFile
  editor: RefObject<EditorHandle | null>
  files: VaultFile[]
  go: (file: VaultFile, link?: Appearance | Backlink) => void
  match: (name: string) => void
  create: (name: string) => void
  settings: () => void
}

type Row = EditorEntity & { count: number; known: boolean }

function rowsFor(entities: EditorEntity[], path: string | undefined, findings: Finding[]) {
  const rows = new Map<string, Row>()
  const names = new Map<string, string>()
  for (const entity of entities) {
    const key = nameKey(entity.name)
    for (const name of [entity.name, ...entity.aliases]) names.set(nameKey(name), key)
    const appearances = (entity.appearances ?? []).filter((hit) => !path || hit.path === path)
    // Linked prose appears in both indexes. Consume one backlink for each
    // occurrence, retaining metadata links and links outside chapters.
    const covered = new Map<string, number>()
    for (const hit of appearances)
      if (hit.linked) {
        const id = hit.path + ':' + hit.line
        covered.set(id, (covered.get(id) ?? 0) + 1)
      }
    const links = entity.links.filter((link) => {
      if (path && link.path !== path) return false
      const id = link.path + ':' + link.line
      const left = covered.get(id) ?? 0
      if (!left) return true
      covered.set(id, left - 1)
      return false
    })
    rows.set(key, {
      ...entity,
      key,
      appearances,
      links,
      count: appearances.length + links.length,
      known: true,
    })
  }
  for (const finding of findings) {
    const key = names.get(nameKey(finding.name)) ?? nameKey(finding.name)
    const row = rows.get(key)
    if (!row) rows.set(key, { ...finding, key, aliases: [], links: [], appearances: [] })
    else {
      if (!row.kind || row.kind === 'unknown') row.kind = finding.kind
      row.count = Math.max(row.count, finding.count)
    }
  }
  return [...rows.values()]
    .filter((row) => row.count)
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
}

export function findMentions(editor: EditorHandle, name: string, text: string, hit?: Appearance) {
  const matches: (EntityTarget & { excerpt: string })[] = []
  if (!text) return matches
  const { view } = editor
  const { doc } = view.state
  const position = hit && appearancePosition(editor, hit)
  doc.descendants((block, pos) => {
    if (block.type.spec.code) return false
    if (!block.isTextblock) return true
    const prose = block.textBetween(0, block.content.size, '', '\n')
    for (let start = prose.indexOf(text); start >= 0; start = prose.indexOf(text, start + text.length)) {
      const end = start + text.length
      const from = pos + 1 + start
      if (position !== undefined && position !== from) continue
      if (/[\p{L}\p{N}]/u.test(prose[start - 1] ?? '') || /[\p{L}\p{N}]/u.test(prose[end] ?? '')) continue
      const mention = { start, end, name, text, kind: 'unknown' as const, known: true, confidence: null }
      if (!proseMentions(block, prose, [mention]).length) continue
      matches.push({
        view,
        doc,
        from,
        to: from + text.length,
        hit: mention,
        excerpt: prose.slice(Math.max(0, start - 32), end + 32),
      })
    }
    return false
  })
  return matches
}

export function Entities({ catalog, analysis, current, editor, files, go, create, match, settings }: Props) {
  const [vault, setVault] = useState(false)
  const [search, setSearch] = useState('')
  const [ignored, setIgnored] = useState<string[]>([])
  const [message, setMessage] = useState('')
  const { running, result, stale, live, analyze, error, status } = analysis
  const rows = useMemo(
    () => rowsFor(catalog.entities, vault ? undefined : current.path, vault ? [] : (result?.findings ?? [])),
    [catalog.entities, vault, current.path, result],
  )
  const visible = rows.filter(
    (row) =>
      (row.known || !ignored.includes(row.key)) &&
      [row.name, ...row.aliases].some((name) => nameKey(name).includes(nameKey(search))),
  )
  const groups = [
    ['Characters', visible.filter((row) => row.known && row.kind === 'person')],
    ['Places', visible.filter((row) => row.known && row.kind === 'place')],
    ['Other', visible.filter((row) => row.known && !['person', 'place'].includes(row.kind))],
    ['Discoveries', visible.filter((row) => !row.known)],
  ] as const
  function link(name: string, text: string, hit?: Appearance) {
    const target = editor.current && findMentions(editor.current, name, text, hit)[0]
    setMessage(
      target && insertEntityLink(target, name)
        ? ''
        : 'Could not locate that mention. Refresh the chapter analysis.',
    )
  }
  return (
    <section id="entities" aria-label="Entities">
      <div className="entity-tools">
        <div className="sidebar-tabs">
          <button aria-pressed={!vault} onClick={() => setVault(false)}>
            This chapter
          </button>
          <button aria-pressed={vault} onClick={() => setVault(true)}>
            Entire vault
          </button>
        </div>
        <input
          type="search"
          aria-label="Filter entities"
          placeholder="Filter by name or alias"
          autoCapitalize="off"
          autoCorrect="off"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
        <div className="entity-actions">
          {vault ? (
            <small>Saved references across the vault</small>
          ) : (
            <>
              {live && <small>Live</small>}
              <button disabled={running} onClick={analyze} title={live ? 'Refresh analysis' : undefined}>
                {running ? 'Analyzing…' : live ? '↻ Refresh' : 'Analyze chapter'}
              </button>
            </>
          )}
          <button
            className="entity-settings"
            aria-label="Entity model settings"
            title="Entity model settings"
            onClick={settings}
          >
            ⚙
          </button>
        </div>
        {!vault && result && (
          <small role="status" title={result.gliner ? 'GLiNER + dictionary' : 'Dictionary only'}>
            {error
              ? 'Last scan failed'
              : running
                ? 'Analyzing…'
                : stale
                  ? 'Changes since last analysis'
                  : status === 'Pending'
                    ? 'Analysis pending'
                    : 'Analysis up to date'}{' '}
            · Saved passages below
          </small>
        )}
      </div>
      {(catalog.warning || (!vault && (error || result?.warning)) || message) && (
        <p role="alert">{message || catalog.warning || error || result?.warning}</p>
      )}
      {!visible.length && (
        <p>{catalog.loading ? 'Loading…' : search ? 'No matching names.' : 'No entities found.'}</p>
      )}
      {groups.map(
        ([label, items]) =>
          items.length > 0 && (
            <details open key={label}>
              <summary>
                {label} · {items.length}
              </summary>
              {items.map((row) =>
                row.known ? (
                  <EntityRow
                    key={row.key}
                    row={row}
                    files={files}
                    go={go}
                    current={current}
                    link={link}
                    across={
                      vault
                        ? undefined
                        : () => {
                            setSearch(row.name)
                            setVault(true)
                          }
                    }
                  />
                ) : (
                  <div className="discovery" key={row.key}>
                    <strong>{row.name}</strong> · {row.count}
                    <small>{row.kind === 'person' ? 'Character' : row.kind}</small>
                    <div className="entity-actions">
                      <button disabled={running || stale} onClick={() => create(row.name)}>
                        Create sheet
                      </button>
                      <button onClick={() => setIgnored([...ignored, row.key])}>Ignore</button>
                    </div>
                    {files.some((file) => file.path.startsWith('StoryBible/')) && (
                      <button disabled={running || stale} onClick={() => match(row.name)}>
                        Match to existing sheet…
                      </button>
                    )}
                  </div>
                ),
              )}
            </details>
          ),
      )}
      {!vault && ignored.length > 0 && (
        <button onClick={() => setIgnored([])}>Restore ignored ({ignored.length})</button>
      )}
    </section>
  )
}

function EntityRow({
  row,
  files,
  go,
  current,
  link,
  across,
}: Pick<Props, 'files' | 'go' | 'current'> & {
  row: Row
  link: (name: string, text: string, hit: Appearance) => void
  across?: () => void
}) {
  const [expanded, setExpanded] = useState(false)
  const field = row.kind === 'person' ? 'characters' : row.kind === 'place' ? 'places' : 'tags'
  const linked = row.appearances.filter((hit) => hit.linked).length + row.links.length
  const plain = row.appearances.length + row.links.length - linked
  const sheet =
    expanded &&
    files.find(
      (file) =>
        file.path.startsWith('StoryBible/') &&
        nameKey(file.navigation.title ?? sheetNames(file)[0] ?? '') === row.key,
    )
  const chapters = new Map<string, Map<number, Appearance[]>>()
  if (expanded)
    for (const hit of row.appearances) {
      const scenes = chapters.get(hit.path) ?? new Map<number, Appearance[]>()
      const hits = scenes.get(hit.scene) ?? []
      hits.push(hit)
      scenes.set(hit.scene, hits)
      chapters.set(hit.path, scenes)
    }
  return (
    <details
      className="entity-row"
      open={expanded}
      onToggle={(event) => setExpanded(event.currentTarget.open)}
    >
      <summary>
        <i data-color={propertyColor(field, row.name)} />
        {row.name} · {row.count}
      </summary>
      {expanded && (
        <>
          <div className="entity-actions">
            {sheet && <button onClick={() => go(sheet)}>Open sheet</button>}
            {across && <button onClick={across}>View across vault</button>}
          </div>
          <small>
            {linked} linked · {plain} unlinked in saved files
          </small>
          {files
            .filter((file) => chapters.has(file.path))
            .sort((a, b) => (a.navigation.position ?? Infinity) - (b.navigation.position ?? Infinity))
            .map((file) => (
              <section key={file.path}>
                {!across && <strong>{title(file)}</strong>}
                {Array.from(chapters.get(file.path)!, ([scene, hits]) => (
                  <details open key={scene}>
                    <summary>
                      Scene {scene} · {hits.length}
                    </summary>
                    {hits.map((hit, i) => (
                      <div className="entity-actions" key={i}>
                        <button className="entity-passage" onClick={() => go(file, hit)}>
                          <small>
                            {hit.linked ? 'Linked' : 'Detected'} · Line {hit.line}
                          </small>
                          {hit.excerpt}
                        </button>
                        {!hit.linked && file.path === current.path && (
                          <button onClick={() => link(row.name, hit.text, hit)}>Link</button>
                        )}
                      </div>
                    ))}
                  </details>
                ))}
              </section>
            ))}
          {row.links.map((item, i) => {
            const file = files.find((entry) => entry.path === item.path)
            return (
              <button key={i} disabled={!file} onClick={() => file && go(file, item)}>
                {file ? title(file) : item.path} · {item.line ? 'Line ' + item.line : 'Properties'}
              </button>
            )
          })}
        </>
      )}
    </details>
  )
}
