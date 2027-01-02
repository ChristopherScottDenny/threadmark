import { SearchInput, type QueryEditor } from './SearchInput'
import { useEffect, useEffectEvent, useMemo, useRef, useState } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { TextSelection } from '@milkdown/kit/prose/state'
import { parseDocument } from 'yaml'
import { visibleBlock } from './localFind'
import { title } from './Explorer'
import type { EditorHandle } from './EditorPane'
import type { useFilePane } from './useFilePane'
import type { SearchError, SearchRequest, SearchFile, VaultFile, Passage } from './types/vault'

export interface SearchHit {
  path: string
  passage: Passage
  range: [number, number]
}

// The editor stores wikilink syntax in the text node. Project visible characters
// back to document positions so a result selects the caption, including repeats.
export function jumpToSearch(editor: EditorHandle, hit: SearchHit) {
  const { view } = editor
  const { doc, tr } = view.state
  let ordinal = 0
  let found = false
  doc.descendants((node, pos) => {
    if (found) return false
    if (!node.isTextblock) return true
    const { text: visible, offsets } = visibleBlock(node, pos)
    if (!visible || ordinal++ !== hit.passage.ordinal) return false
    const [a, b] = hit.range
    if (visible !== hit.passage.text) return false
    view.dispatch(tr.setSelection(TextSelection.create(doc, offsets[a], offsets[b - 1] + 1)).scrollIntoView())
    view.focus()
    found = true
    return false
  })
  return found
}

type Pane = ReturnType<typeof useFilePane>
interface Props {
  files: VaultFile[]
  left: Pane
  right: Pane
  refresh?: object
  launch: { seed?: string } | null
  go: (file: VaultFile, hit?: SearchHit) => void
}

function draft(pane: Pane) {
  if (!pane.current || !(pane.dirty || pane.metadata)) return []
  const { path, frontmatter, body } = pane.current
  return [
    {
      path,
      frontmatter: pane.metadata?.toString({ lineWidth: 0 }) ?? frontmatter,
      body: pane.file.current?.markdown() ?? body,
    },
  ]
}

function suggestionIndex(files: VaultFile[], panes: Pick<Pane, 'current' | 'metadata'>[]) {
  const choices = new Map<string, Set<string>>(
    ['tag', 'character', 'place'].map((key) => [key, new Set<string>()]),
  )
  for (const file of files) {
    const draft = panes.find((p) => p.current === file)?.metadata
    if (!draft && !file.frontmatter) continue
    try {
      const yaml = draft ?? parseDocument(file.frontmatter)
      if (yaml.errors.length) continue
      const data: unknown = yaml.toJS({ maxAliasCount: 0 })
      if (!data || typeof data !== 'object') continue
      for (const [key, raw] of Object.entries(data)) {
        if (key === 'path' || key === 'tag' || !/^[\p{L}\p{N}_.-]+$/u.test(key)) continue
        const fields = [key]
        if (key === 'tags') fields.push('tag')
        if (key === 'characters' && !('character' in data)) fields.push('character')
        if (key === 'places' && !('place' in data)) fields.push('place')
        const values = new Set<string>()
        for (const item of Array.isArray(raw) ? raw : [raw]) {
          if (['string', 'boolean', 'number'].includes(typeof item)) values.add(String(item))
        }
        for (const field of fields) {
          const existing = choices.get(field)
          if (existing) values.forEach((value) => existing.add(value))
          else choices.set(field, new Set(values))
        }
      }
    } catch {
      continue
    }
  }
  return choices
}

function Group({ file, passages, go }: { file: VaultFile; passages: Passage[]; go: Props['go'] }) {
  const [limit, setLimit] = useState(30)
  const count = passages.reduce((total, p) => total + p.ranges.length, 0)
  if (!count)
    return (
      <button className="file-match" title={file.path} onClick={() => go(file)}>
        {title(file)}
      </button>
    )
  // Keep manuscript order within each tier, including across paragraphs.
  type Hit = { passage: Passage; range: [number, number]; approximate: boolean }
  const exact: Hit[] = []
  const fuzzy: Hit[] = []
  for (const passage of passages) {
    let next = 0
    for (const [i, range] of passage.ranges.entries()) {
      const approximate = passage.approximate[next] === i
      if (approximate) next++
      const bucket = approximate ? fuzzy : exact
      if (bucket.length < limit) bucket.push({ passage, range, approximate })
      if (exact.length === limit) break
    }
    if (exact.length === limit) break
  }
  const hits = [...exact, ...fuzzy.slice(0, limit - exact.length)]
  return (
    <details open>
      <summary title={file.path}>
        {title(file)} <small>({count})</small>
      </summary>
      {hits.map(({ passage: p, range, approximate }) => {
        const [a, b] = range
        return (
          <button
            key={[p.ordinal, a, b].join('-')}
            className="passage"
            onClick={() => go(file, { path: file.path, passage: p, range })}
          >
            {approximate && <small>Approximate · </small>}
            {a > 36 && '…'}
            {p.text.slice(Math.max(0, a - 36), a)}
            <mark>{p.text.slice(a, b)}</mark>
            {p.text.slice(b, b + 42)}
            {b + 42 < p.text.length && '…'}
          </button>
        )
      })}
      {count > limit && <button onClick={() => setLimit(limit + 30)}>Show more matches</button>}
    </details>
  )
}

export function Search({ files, left, right, launch, go, refresh }: Props) {
  const input = useRef<HTMLInputElement>(null)
  const editor = useRef<QueryEditor>(null)
  const results = useRef<HTMLDivElement>(null)
  const [query, setQuery] = useState('')
  const [scope, setScope] = useState('')
  const [caseSensitive, setCase] = useState(false)
  const [whole, setWhole] = useState(false)
  const [fuzzy, setFuzzy] = useState(false)
  const [error, setError] = useState<SearchError>()
  const [data, setData] = useState<SearchFile[]>()
  const selectQuery = useEffectEvent(() => {
    if (query) editor.current?.select()
  })
  useEffect(() => {
    if (!launch) return
    if (launch.seed !== undefined) setQuery(launch.seed)
    input.current?.focus()
    selectQuery()
  }, [launch])
  const live = useEffectEvent(() => [...draft(left), ...draft(right)])
  const active = !!launch
  useEffect(() => {
    if (!active || !query.trim()) return
    let stale = false
    setData(undefined)
    setError(undefined)
    const timer = setTimeout(async () => {
      try {
        const request: SearchRequest = {
          query,
          scope,
          case_sensitive: caseSensitive,
          whole_word: whole,
          fuzzy,
          drafts: live(),
        }
        const rows = await invoke<SearchFile[]>('search_vault', { request })
        if (!stale) setData(rows)
      } catch (reason) {
        if (!stale)
          setError(
            reason && typeof reason === 'object' && 'message' in reason
              ? (reason as SearchError)
              : { message: String(reason), offset: null },
          )
      }
    }, 180)
    return () => {
      stale = true
      clearTimeout(timer)
    }
  }, [
    active,
    query,
    scope,
    whole,
    caseSensitive,
    fuzzy,
    files,
    refresh,
    left.editVersion,
    right.editVersion,
    left.dirty,
    right.dirty,
    left.metadata,
    right.metadata,
  ])
  const leftFile = left.current
  const rightFile = right.current
  const index = useMemo(
    () =>
      active
        ? suggestionIndex(files, [
            { current: leftFile, metadata: left.metadata },
            { current: rightFile, metadata: right.metadata },
          ])
        : new Map<string, Set<string>>(),
    [files, active, leftFile, rightFile, left.metadata, right.metadata],
  )
  const groups = useMemo(() => {
    const byPath = new Map(files.map((file) => [file.path, file]))
    return (data ?? [])
      .flatMap((row) => {
        const file = byPath.get(row.path)
        return file ? [{ file, passages: row.passages }] : []
      })
      .sort(
        (a, b) =>
          (a.file.navigation.position ?? Infinity) - (b.file.navigation.position ?? Infinity) ||
          a.file.path.localeCompare(b.file.path, undefined, { numeric: true }),
      )
  }, [data, files])
  if (!active) return null
  const count = groups.reduce((n, g) => n + g.passages.reduce((s, p) => s + p.ranges.length, 0), 0)
  return (
    <section
      aria-label="Vault search"
      className="vault-search"
      onKeyDown={(e) => {
        if (e.nativeEvent.isComposing || !['ArrowDown', 'ArrowUp', 'Enter'].includes(e.key)) return
        if (e.target !== input.current && !results.current?.contains(e.target as Node)) return
        if (e.key === 'Enter' && e.target !== input.current) return
        const hits = Array.from(results.current?.querySelectorAll<HTMLButtonElement>('button') ?? []).filter(
          (button) => button.getClientRects().length,
        )
        if (!hits.length) return
        e.preventDefault()
        if (e.key === 'Enter') return hits[0].click()
        const i = hits.indexOf(e.target as HTMLButtonElement)
        if (i === 0 && e.key === 'ArrowUp') return input.current?.focus()
        hits[(i + (e.key === 'ArrowDown' ? 1 : i < 0 ? 0 : -1) + hits.length) % hits.length].focus()
      }}
    >
      <SearchInput editor={editor} input={input} index={index} query={query} change={setQuery} />
      <div className="search-options">
        <select value={scope} aria-label="Search scope" onChange={(e) => setScope(e.target.value)}>
          <option value="">Entire vault</option>
          <option value="Chapters/">Manuscript</option>
          <option value="StoryBible/">Story Bible</option>
        </select>
        <button
          title="Match case"
          aria-label="Match case"
          aria-pressed={caseSensitive}
          onClick={() => setCase(!caseSensitive)}
        >
          <span aria-hidden="true">Aa</span>
        </button>
        <button
          title="Whole words"
          aria-label="Whole words"
          aria-pressed={whole}
          onClick={() => setWhole(!whole)}
        >
          <svg aria-hidden="true" width="20" height="20" viewBox="0 0 20 20">
            <text x="10" y="13" textAnchor="middle" fill="currentColor" fontSize="13">
              ab
            </text>
            <path d="M2 14v3h16v-3" fill="none" stroke="currentColor" strokeWidth="1.5" />
          </svg>
        </button>
        <button title="Fuzzy" aria-label="Fuzzy" aria-pressed={fuzzy} onClick={() => setFuzzy(!fuzzy)}>
          <svg
            aria-hidden="true"
            width="20"
            height="20"
            viewBox="0 0 20 20"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.7"
            strokeLinecap="round"
          >
            <path d="M3 8c5-6 9 6 14 0M3 13c5-6 9 6 14 0" />
          </svg>
        </button>
      </div>
      {!query.trim() ? (
        <p>
          Combine filters with AND, OR, NOT and parentheses. Try <code>tag:Car AND “door slammed”</code> or{' '}
          <code>pov:Rosa OR slamed~</code>.
        </p>
      ) : error ? (
        <div role="alert">
          {error.message}
          {error.offset != null && (
            <button
              onClick={() => {
                input.current?.focus()
                editor.current?.select(error.offset!, error.offset!)
              }}
            >
              Go to error at position {error.offset + 1}
            </button>
          )}
        </div>
      ) : (
        <>
          <p role="status">
            {!data
              ? 'Searching…'
              : !groups.length
                ? 'No matches'
                : [
                    count ? count + (count === 1 ? ' match' : ' matches') : '',
                    groups.length + (groups.length === 1 ? ' file' : ' files'),
                  ]
                    .filter(Boolean)
                    .join(' in ')}
          </p>
          <div ref={results} className="search-results">
            {groups.map((group) => (
              <Group key={group.file.path} {...group} go={go} />
            ))}
          </div>
        </>
      )}
    </section>
  )
}
