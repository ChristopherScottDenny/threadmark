import { FileIcon, fileKind } from './FileIcon'
import { Fragment, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { chapterName, manuscriptWords, orderedFiles, title, words } from './Explorer'
import { fuzzyScore } from './fuzzyScore'
import { Modal } from './Modal'
import { nameKey, sheetNames } from './storySheets'
import type { VaultFile, VaultSnapshot } from './types/vault'

interface Props {
  vault: VaultSnapshot | null
  current?: VaultFile
  recent: string[]
  split: boolean
  error: string
  close: () => void
  select: (file: VaultFile, beside: boolean, readOnly?: boolean) => void
}

const filters = ['All', 'Chapters', 'Characters', 'Places', 'Items'] as const

// Allow one insertion, deletion, substitution or adjacent swap in a title.
function nearTitle(title: string, query: string) {
  if (query.length < 4 || Math.abs(title.length - query.length) > 1) return false
  const [a, b] = title.length <= query.length ? [title, query] : [query, title]
  let i = 0
  while (i < a.length && a[i] === b[i]) i++
  if (a.length !== b.length) return a.slice(i) === b.slice(i + 1)
  return (
    a.slice(i + 1) === b.slice(i + 1) ||
    (a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2))
  )
}

function describe(file: VaultFile) {
  const kind = fileKind(file)
  const chapter = kind === 'Chapters'
  const label = chapter ? chapterName(file) : title(file)
  const detail =
    kind === 'Characters'
      ? 'Character'
      : kind === 'Places'
        ? 'Place'
        : kind === 'Items'
          ? 'Item'
          : words(file.words)
  const names = [label, title(file), file.path.split('/').pop()!, file.path]
  if (chapter && file.navigation.position != null) names.push(String(file.navigation.position))
  if (file.path.startsWith('StoryBible/')) names.push(...sheetNames(file))
  return { file, kind, label, detail, titleKey: nameKey(title(file)), keys: names.map(nameKey) }
}

export function FilePicker({ vault, current, recent, split, error, close, select }: Props) {
  const [readOnly, setReadOnly] = useState(split && vault?.files.length === 1)
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<(typeof filters)[number]>('All')
  const [selected, setSelected] = useState(0)
  const input = useRef<HTMLInputElement>(null)
  const active = useRef<HTMLDivElement>(null)
  const entries = useMemo(() => orderedFiles(vault?.files ?? []).map(describe), [vault?.files])
  const duplicateTitles = useMemo(() => {
    const seen = new Set<string>()
    const duplicates = new Set<string>()
    for (const { titleKey: key } of entries) {
      if (seen.has(key)) duplicates.add(key)
      seen.add(key)
    }
    return duplicates
  }, [entries])
  const search = nameKey(query)
  const results = useMemo(() => {
    const available = entries.filter(
      (row) => (!split || readOnly || row.file !== current) && (filter === 'All' || row.kind === filter),
    )
    if (search) {
      return available
        .map((row) => ({
          ...row,
          group: '',
          score: Math.min(
            nearTitle(row.titleKey, search) ? 2 : Infinity,
            ...row.keys.map((key) => (key === search ? -1 : fuzzyScore(key, search))),
          ),
        }))
        .filter((row) => Number.isFinite(row.score))
        .sort((a, b) => a.score - b.score)
    }
    const paths = recent.filter((path) => path !== current?.path).slice(0, 5)
    const recentRows =
      filter === 'All' ? paths.flatMap((path) => available.filter((row) => row.file.path === path)) : []
    return [
      ...recentRows.map((row) => ({ ...row, group: 'Recent' })),
      ...available
        .filter((row) => !recentRows.includes(row))
        .map((row) => ({
          ...row,
          group:
            row.kind === 'Chapters'
              ? 'Chapters'
              : row.file.path.startsWith('StoryBible/')
                ? 'Story Bible'
                : 'Files',
        })),
    ]
  }, [entries, current, recent, split, readOnly, filter, search])
  const index = Math.min(selected, results.length - 1)
  const choice = results[index]
  const canSplit = !!current && !split && !!choice && choice.file !== current
  // The native dialog focuses its first button when it opens.
  useLayoutEffect(() => {
    input.current?.focus()
  }, [])
  useLayoutEffect(() => {
    active.current?.scrollIntoView({ block: 'nearest' })
  }, [index, results])

  return (
    <Modal id="quick-open" aria-labelledby="vault-title" onCancel={close}>
      <div className="quick-heading">
        <h2 id="vault-title">{split ? 'Open in split view' : 'Quick Open'}</h2>
        {split && (
          <label>
            <input
              type="checkbox"
              checked={readOnly}
              onChange={(e) => {
                setReadOnly(e.target.checked)
                input.current?.focus()
              }}
            />{' '}
            Read only
          </label>
        )}
        <button aria-label="Close" title="Close" onClick={close}>
          Esc
        </button>
      </div>
      <p id="total" role={error ? 'alert' : undefined}>
        {error || (vault && vault.name + ' · ' + words(manuscriptWords(vault.files)))}
      </p>
      {!error && (
        <>
          <div className="quick-search">
            <svg
              width="19"
              height="19"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              aria-hidden="true"
            >
              <circle cx="10" cy="10" r="7" />
              <path d="m15 15 6 6" />
            </svg>
            <input
              ref={input}
              type="text"
              role="combobox"
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="off"
              aria-label="Search files"
              placeholder="Search files and aliases…"
              value={query}
              aria-expanded="true"
              aria-controls="quick-results"
              aria-autocomplete="list"
              aria-activedescendant={choice ? 'quick-file-' + index : undefined}
              onChange={(e) => {
                setQuery(e.target.value)
                setSelected(0)
              }}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing) return
                if (
                  (e.key === 'ArrowLeft' || e.key === 'ArrowRight') &&
                  !e.shiftKey &&
                  !e.altKey &&
                  !e.ctrlKey &&
                  !e.metaKey
                ) {
                  e.preventDefault()
                  const step = e.key === 'ArrowRight' ? 1 : -1
                  setFilter(
                    (previous) =>
                      filters[(filters.indexOf(previous) + step + filters.length) % filters.length],
                  )
                  setSelected(0)
                  return
                }
                if (!choice) return
                if (e.key === 'ArrowDown') setSelected((index + 1) % results.length)
                else if (e.key === 'ArrowUp') setSelected((index + results.length - 1) % results.length)
                else if (e.key === 'Enter') select(choice.file, split || (canSplit && e.shiftKey), readOnly)
                else return
                e.preventDefault()
              }}
            />
          </div>
          <div className="quick-filters" role="group" aria-label="File type">
            {filters.map((kind) => (
              <button
                key={kind}
                aria-pressed={kind === filter}
                onClick={() => {
                  setFilter(kind)
                  setSelected(0)
                  input.current?.focus()
                }}
              >
                {kind}
              </button>
            ))}
          </div>
          <div id="quick-results" role="listbox" aria-label="Vault files">
            {results.map(({ file, label, kind, detail, group, titleKey }, i) => (
              <Fragment key={file.path}>
                {group && results[i - 1]?.group !== group && (
                  <div className="quick-group" role="presentation">
                    {group}
                  </div>
                )}
                <div
                  role="option"
                  id={'quick-file-' + i}
                  title={file.path}
                  aria-selected={i === index}
                  aria-current={file === current ? 'page' : undefined}
                  ref={i === index ? active : null}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={(e) =>
                    select(file, split || (e.shiftKey && !!current && file !== current), readOnly)
                  }
                >
                  <FileIcon kind={kind} />
                  <span className="quick-name">
                    {label}
                    {duplicateTitles.has(titleKey) && <small className="quick-path">{file.path}</small>}
                  </span>
                  {file === current && <span className="quick-current">Current</span>}
                  <span className="quick-detail">{detail}</span>
                </div>
              </Fragment>
            ))}
          </div>
          {!choice && <p role="status">{entries.length ? 'No matching files' : 'No Markdown files found'}</p>}
          <div className="quick-hints">
            <span>↑ ↓ Navigate</span>
            <span>↵ {split ? 'Open in split view' : 'Open'}</span>
            {canSplit && <span>⇧ ↵ Split</span>}
          </div>
        </>
      )}
    </Modal>
  )
}
