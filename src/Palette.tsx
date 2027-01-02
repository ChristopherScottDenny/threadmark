import { fuzzyScore } from './fuzzyScore'
import { useLayoutEffect, useRef, useState } from 'react'
import { Modal } from './Modal'
import { commandGroups, desktopGroups, palette } from './commands'

const aliases: Record<string, string> = {
  guide: 'help documentation manual user guide',
  'release-notes': "changelog what's new",
  support: 'donate donation sponsor ko-fi kofi',
  about: 'version build licenses notices',
  book: 'edit book properties',
  properties: 'properties',
  files: 'switch file',
  revision: 'git commit snapshot',
  diff: 'diff',
  model: 'gliner',
  create: 'create vault',
}

interface Props {
  readOnly: boolean
  showShortcuts: boolean
  split: boolean
  canSplit: boolean
  hasVault: boolean
  desktop: boolean
  inFile: boolean
  chapter?: boolean
  run: (id: string) => void
  close: () => void
}

export function Palette({
  readOnly,
  showShortcuts,
  split,
  canSplit,
  hasVault,
  desktop,
  inFile,
  chapter,
  run,
  close,
}: Props) {
  const groups = (desktop ? desktopGroups : commandGroups)({
    split,
    canSplit,
    hasVault,
    desktop,
    inFile,
    readOnly,
    chapter,
  })
  const entries = Object.entries(groups).flatMap(([group, items]) =>
    items.map(([action, label, shortcut]) => ({ group, action, label, shortcut })),
  )
  const [shortcuts, setShortcuts] = useState(showShortcuts)
  const [search, setSearch] = useState('')
  const [selected, setSelected] = useState(0)
  const active = useRef<HTMLDivElement>(null)
  const query = search.trim().toLowerCase()
  const source = shortcuts
    ? [
        { group: 'View', action: palette[0], label: palette[1], shortcut: palette[2] },
        ...entries.filter((entry) => entry.shortcut),
      ]
    : entries
  const matches = source
    .map((entry) => ({
      ...entry,
      rank: Math.min(fuzzyScore(entry.label, query), fuzzyScore(aliases[entry.action] ?? '', query)),
    }))
    .filter((entry) => Number.isFinite(entry.rank))
    .sort((a, b) => a.rank - b.rank)

  useLayoutEffect(() => {
    active.current?.scrollIntoView({ block: 'nearest' })
  }, [selected, query, shortcuts])

  function choose(action: string) {
    if (action === 'help') {
      setShortcuts(true)
      setSearch('')
      setSelected(0)
    } else run(action)
  }

  return (
    <Modal id="palette" aria-label="Command palette" onCancel={close}>
      <input
        type="text"
        role="combobox"
        aria-label="Search commands"
        aria-controls="results"
        aria-expanded="true"
        aria-autocomplete="list"
        autoComplete="off"
        autoFocus
        aria-activedescendant={matches.length ? 'command-' + matches[selected].action : undefined}
        placeholder={shortcuts ? 'Search keyboard shortcuts…' : 'Search commands…'}
        value={search}
        onChange={(e) => {
          setSearch(e.target.value)
          setSelected(0)
        }}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing || !matches.length) return
          if (e.key === 'Enter') choose(matches[selected].action)
          else if (e.key === 'ArrowDown') setSelected((selected + 1) % matches.length)
          else if (e.key === 'ArrowUp') setSelected((selected + matches.length - 1) % matches.length)
          else return
          e.preventDefault()
        }}
      />
      <div id="results" role="listbox" aria-label="Commands">
        {!matches.length && 'No matching commands'}
        {matches.map(({ action, label, shortcut, group }, i) => (
          <div
            key={action}
            id={'command-' + action}
            role="option"
            data-group={group}
            aria-selected={i === selected}
            ref={i === selected ? active : null}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => choose(action)}
          >
            <span>
              <span className="category">{group}</span>
              {label}
            </span>
            <kbd>{shortcut}</kbd>
          </div>
        ))}
      </div>
      <small>{shortcuts ? 'Keyboard shortcuts' : '↑ ↓ Navigate　 ↵ Run'}　 Esc Close</small>
    </Modal>
  )
}
