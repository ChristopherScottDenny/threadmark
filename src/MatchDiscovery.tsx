import { useMemo, useState } from 'react'
import { Modal } from './Modal'
import { nameKey, sheetKind, sheetNames } from './storySheets'
import type { EntityTarget } from './entityLinks'
import type { VaultFile } from './types/vault'

interface Props {
  files: VaultFile[]
  mentions: (EntityTarget & { excerpt: string })[]
  initial: number
  name: string
  busy: boolean
  error: string
  close: () => void
  apply: (path: string, title: string, alias: boolean, targets: EntityTarget[]) => void
}

export function MatchDiscovery({ files, mentions, initial, name, busy, error, close, apply }: Props) {
  const [query, setQuery] = useState('')
  const [path, setPath] = useState('')
  const [alias, setAlias] = useState(false)
  const [scope, setScope] = useState(initial)
  const sheets = useMemo(
    () =>
      files
        .filter((file) => file.path.startsWith('StoryBible/'))
        .map((file) => {
          const [title, ...aliases] = sheetNames(file)
          return { path: file.path, title: file.navigation.title || title, aliases, kind: sheetKind(file) }
        })
        .filter((sheet) => sheet.title && !/[[\]|#\r\n]/.test(sheet.title)),
    [files],
  )
  const results = sheets.filter((sheet) =>
    [sheet.title, ...sheet.aliases].some((value) => nameKey(value).includes(nameKey(query))),
  )
  const selected = results.find((sheet) => sheet.path === path) ?? results[0]
  const taken = sheets.some((sheet) =>
    [sheet.title, ...sheet.aliases].some((value) => nameKey(value) === nameKey(name)),
  )
  const targets = scope < 0 ? mentions : mentions.slice(scope, scope + 1)
  return (
    <Modal
      id="entity-picker"
      aria-label="Match to existing sheet"
      onCancel={(event) => {
        event.preventDefault()
        if (!busy) close()
      }}
    >
      <div className="sheet-kicker">Story Bible</div>
      <h2>Match “{name}”</h2>
      <input
        type="search"
        aria-label="Search sheets"
        autoFocus
        placeholder="Search names and aliases"
        value={query}
        disabled={busy}
        onChange={(event) => {
          setQuery(event.target.value)
          setPath('')
        }}
        onKeyDown={(event) => {
          if (!selected || !['ArrowDown', 'ArrowUp'].includes(event.key)) return
          event.preventDefault()
          const index =
            (results.indexOf(selected) + (event.key === 'ArrowDown' ? 1 : -1) + results.length) %
            results.length
          setPath(results[index].path)
          event.currentTarget.nextElementSibling?.children[index]?.scrollIntoView({ block: 'nearest' })
        }}
      />
      <div className="match-results">
        {results.map((sheet) => (
          <button
            key={sheet.path}
            aria-pressed={selected === sheet}
            disabled={busy}
            onClick={() => setPath(sheet.path)}
          >
            {sheet.title}
            <small>
              {[{ person: 'Character', place: 'Place', object: 'Item' }[sheet.kind], ...sheet.aliases].join(
                ' · ',
              )}
            </small>
          </button>
        ))}
        {!selected && <p>No matching sheets</p>}
      </div>
      {mentions.length ? (
        <label>
          Link in this chapter
          <select value={scope} disabled={busy} onChange={(event) => setScope(Number(event.target.value))}>
            {mentions.map((hit, i) => (
              <option key={hit.from} value={i}>
                {i + 1}. {hit.excerpt}
              </option>
            ))}
            {mentions.length > 1 && <option value={-1}>All {mentions.length} matching mentions</option>}
          </select>
        </label>
      ) : (
        <p role="alert">No unlinked matches. Refresh the chapter analysis.</p>
      )}
      {taken ? (
        <small>This name is already in the Story Bible.</small>
      ) : (
        <label className="match-alias">
          <input
            type="checkbox"
            checked={alias}
            disabled={busy}
            onChange={(event) => setAlias(event.target.checked)}
          />
          Save “{name}” as an alias for future scans
        </label>
      )}
      {selected && (
        <small>
          Links to {selected.title} and keeps “{name}” in your prose.
        </small>
      )}
      {error && <p role="alert">{error}</p>}
      <div className="sheet-footer">
        <button disabled={busy} onClick={close}>
          Cancel
        </button>
        <button
          disabled={busy || !selected || !targets.length}
          onClick={() => apply(selected.path, selected.title, alias && !taken, targets)}
        >
          {scope < 0 ? 'Link all ' + targets.length : 'Link mention'}
        </button>
      </div>
    </Modal>
  )
}
