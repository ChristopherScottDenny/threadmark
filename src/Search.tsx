import { useEffect, useEffectEvent, useMemo, useRef, useState } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { TextSelection } from '@milkdown/kit/prose/state'
import { parseDocument } from 'yaml'
import { scan } from './InlineLinks'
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
    const raw = node.textBetween(0, node.content.size, '', '\n')
    if (!raw) return false
    if (ordinal++ !== hit.passage.ordinal) return false
    const offsets: number[] = []
    let visible = ''
    function append(from: number, to: number) {
      visible += raw.slice(from, to).replace(/\n/g, ' ')
      for (let i = from; i < to; i++) offsets.push(pos + 1 + i)
    }
    let cursor = 0
    for (const link of scan(node)) {
      append(cursor, link.from)
      append(link.from + link.offset, link.from + link.offset + link.label.length)
      cursor = link.to
    }
    append(cursor, raw.length)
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
  return [{ path, frontmatter: pane.metadata?.toString({ lineWidth: 0 }) ?? frontmatter,
    body: pane.file.current?.markdown() ?? body }]
}

function suggestionIndex(files: VaultFile[], panes: Pane[]) {
  const choices = new Map<string, Set<string>>()
  for (const file of files) {
    const draft = panes.find(p => p.current === file)?.metadata
    if (!draft && !file.frontmatter) continue
    try {
      const yaml = draft ?? parseDocument(file.frontmatter)
      if (yaml.errors.length) continue
      const data = yaml.toJS({ maxAliasCount: 0 })
      if (!data || typeof data !== 'object') continue
      for (const [key, raw] of Object.entries(data)) {
        if (key === 'path' || key === 'tag' || !/^[\p{L}\p{N}_.-]+$/u.test(key)) continue
        const field = key === 'tags' ? 'tag' : key
        const values = choices.get(field) ?? new Set<string>()
        for (const item of Array.isArray(raw) ? raw : [raw]) {
          if (['string', 'boolean', 'number'].includes(typeof item)) values.add(String(item))
        }
        choices.set(field, values)
      }
    } catch { continue }
  }
  return choices
}

function suggestions(index: Map<string, Set<string>>, query: string) {
  const token = query.match(/(?:^|[\s(])([^\s()"]*)$/)?.[1]
  if (token === undefined || !query) return []
  const [field, prefix] = token.split(':')
  const choices = prefix === undefined
    ? [...index.keys()].map(key => key + ':').concat(['AND ', 'OR ', 'NOT ']).filter(key => key.startsWith(token))
    : [...index.get(field) ?? []].filter(v => v.toLowerCase().startsWith(prefix.toLowerCase()))
      .map(v => field + ':' + (!v || /[\s()"“”~]|^(AND|OR|NOT)$/.test(v) ? JSON.stringify(v) : v))
  return choices.slice(0, 8).map(choice => query.slice(0, query.length - token.length) + choice)
}

function Group({ file, passages, go }: { file: VaultFile, passages: Passage[], go: Props['go'] }) {
  const [limit, setLimit] = useState(30)
  const count = passages.reduce((total, p) => total + p.ranges.length, 0)
  if (!count) return <button className="file-match" title={file.path} onClick={() => go(file)}>{title(file)}</button>
  let seen = 0
  return <details open>
    <summary title={file.path}>{title(file)} <small>({count})</small></summary>
    {passages.map(p => seen < limit && p.ranges.slice(0, limit - seen).map(range => {
      const [a, b] = range
      seen++
      return <button key={[p.ordinal, a, b].join('-')} className="passage"
        onClick={() => go(file, { path: file.path, passage: p, range })}>
        {a > 36 && '…'}{p.text.slice(Math.max(0, a - 36), a)}<mark>{p.text.slice(a, b)}</mark>
        {p.text.slice(b, b + 42)}{b + 42 < p.text.length && '…'}
      </button>
    }))}
    {count > limit && <button onClick={() => setLimit(limit + 30)}>Show more matches</button>}
  </details>
}

export function Search({ files, left, right, launch, go, refresh }: Props) {
  const input = useRef<HTMLInputElement>(null)
  const results = useRef<HTMLDivElement>(null)
  const [query, setQuery] = useState('')
  const [scope, setScope] = useState('')
  const [caseSensitive, setCase] = useState(false)
  const [whole, setWhole] = useState(false)
  const [fuzzy, setFuzzy] = useState(false)
  const [error, setError] = useState<SearchError>()
  const [data, setData] = useState<SearchFile[]>()
  useEffect(() => {
    if (!launch) return
    if (launch.seed !== undefined) setQuery(launch.seed)
    input.current?.focus()
    input.current?.select()
  }, [launch])
  const live = useEffectEvent(() => [...draft(left), ...draft(right)])
  const active = !!launch
  useEffect(() => {
    if (!query.trim()) return
    let stale = false
    setData(undefined)
    setError(undefined)
    const timer = setTimeout(async () => {
      try {
        const request: SearchRequest = { query, scope, case_sensitive: caseSensitive, whole_word: whole, fuzzy, drafts: live() }
        const rows = await invoke<SearchFile[]>('search_vault', { request })
        if (!stale) setData(rows)
      } catch (reason) {
        if (!stale) setError(reason && typeof reason === 'object' && 'message' in reason
          ? reason as SearchError : { message: String(reason), offset: null })
      }
    }, 180)
    return () => { stale = true; clearTimeout(timer) }
  }, [query, scope, whole, caseSensitive, fuzzy, files, refresh, left.editVersion, right.editVersion,
    left.dirty, right.dirty, left.metadata, right.metadata])
  const index = useMemo(() => active ? suggestionIndex(files, [left, right]) : new Map(),
    [files, active, left.metadata, right.metadata])
  const options = suggestions(index, query)
  const groups = useMemo(() => {
    const byPath = new Map(files.map(file => [file.path, file]))
    return (data ?? []).flatMap(row => {
      const file = byPath.get(row.path)
      return file ? [{ file, passages: row.passages }] : []
    }).sort((a, b) => (a.file.navigation.position ?? Infinity) - (b.file.navigation.position ?? Infinity)
      || a.file.path.localeCompare(b.file.path, undefined, { numeric: true }))
  }, [data, files])
  if (!active) return null
  const count = groups.reduce((n, g) => n + g.passages.reduce((s, p) => s + p.ranges.length, 0), 0)
  return <section aria-label="Vault search" className="vault-search"
    onKeyDown={e => {
      if (e.nativeEvent.isComposing || !['ArrowDown', 'ArrowUp', 'Enter'].includes(e.key)) return
      if (e.target !== input.current && !results.current?.contains(e.target as Node)) return
      if (e.key === 'Enter' && e.target !== input.current) return
      const hits = Array.from(results.current?.querySelectorAll<HTMLButtonElement>('button') ?? [])
        .filter(button => button.getClientRects().length)
      if (!hits.length) return
      e.preventDefault()
      if (e.key === 'Enter') return hits[0].click()
      const i = hits.indexOf(e.target as HTMLButtonElement)
      if (i === 0 && e.key === 'ArrowUp') return input.current?.focus()
      hits[(i + (e.key === 'ArrowDown' ? 1 : i < 0 ? 0 : -1) + hits.length) % hits.length].focus()
    }}>
    <input ref={input} type="search" autoCapitalize="off" autoCorrect="off" aria-label="Search vault" placeholder="Search vault…" list="query-options"
      value={query} onChange={e => setQuery(e.target.value)} />
    <datalist id="query-options">{options.map(option => <option key={option} value={option} />)}</datalist>
    <div className="search-options">
      <select value={scope} aria-label="Search scope" onChange={e => setScope(e.target.value)}>
        <option value="">Entire vault</option><option value="Chapters/">Manuscript</option>
        <option value="StoryBible/">Story Bible</option>
      </select>
      <button title="Match case" aria-label="Match case" aria-pressed={caseSensitive} onClick={() => setCase(!caseSensitive)}>
        <span aria-hidden="true">Aa</span>
      </button>
      <button title="Whole words" aria-label="Whole words" aria-pressed={whole} onClick={() => setWhole(!whole)}>
        <svg aria-hidden="true" width="20" height="20" viewBox="0 0 20 20">
          <text x="10" y="13" textAnchor="middle" fill="currentColor" fontSize="13">ab</text>
          <path d="M2 14v3h16v-3" fill="none" stroke="currentColor" strokeWidth="1.5"/>
        </svg>
      </button>
      <button title="Fuzzy" aria-label="Fuzzy" aria-pressed={fuzzy} onClick={() => setFuzzy(!fuzzy)}>
        <svg aria-hidden="true" width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round">
          <path d="M3 8c5-6 9 6 14 0M3 13c5-6 9 6 14 0"/>
        </svg>
      </button>
    </div>
    {!query.trim() ? <p>Search prose or combine filters, like <code>tag:Car AND “door slammed”</code>.</p>
      : error ? <div role="alert">{error.message}
        {error.offset != null && <button onClick={() => {
          input.current?.focus()
          input.current?.setSelectionRange(error.offset!, error.offset!)
        }}>Go to error at position {error.offset + 1}</button>}
      </div> : <>
        <p role="status">{!data ? 'Searching…' : !groups.length ? 'No matches' :
          [count ? count + (count === 1 ? ' match' : ' matches') : '', groups.length + (groups.length === 1 ? ' file' : ' files')].filter(Boolean).join(' in ')}</p>
        <div ref={results} className="search-results">{groups.map(group => <Group key={group.file.path} {...group} go={go} />)}</div>
      </>}
  </section>
}
