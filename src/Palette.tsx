import { useLayoutEffect, useRef, useState } from 'react'
import { Modal } from './Modal'

type Entry = [action: string, label: string, shortcut?: string]

const mac = /Mac/.test(navigator.platform)
const mod = mac ? '⌘' : 'Ctrl+'
const shift = mac ? '⇧' : 'Shift+'
const alt = mac ? '⌥' : 'Alt+'

function score(label: string, query: string) {
  const text = label.toLowerCase()
  if (text.startsWith(query)) return 0
  if (text.includes(query)) return 1
  let cursor = 0
  for (const letter of query) {
    const index = text.indexOf(letter, cursor)
    if (index < 0) return Infinity
    cursor = index + 1
  }
  return 2 + cursor
}

interface Props {
  split: boolean
  canSplit: boolean
  hasVault: boolean
  desktop: boolean
  inFile: boolean
  chapter?: boolean
  run: (id: string) => void
  close: () => void
}

export function Palette({ split, canSplit, hasVault, desktop, inFile, chapter, run, close }: Props) {
  const entries: Entry[] = []
  if (desktop) entries.push(['explorer', 'Toggle file explorer', mod+'\\'], ['create', 'New vault'], ['open', 'Open vault', mod+'O'], ['files', 'Switch file', mod+'P'], ['vaults', 'Switch vault'])
  entries.push(['save', inFile ? 'Save file' : 'Save draft', mod+'S'])
  if (desktop) entries.push(['model', 'Entity model settings (GLiNER)'])
  if (hasVault) entries.push(['new-chapter', 'New chapter', chapter ? 'Enter ×3' : ''])
  if (chapter) entries.push(['analyze', 'Analyze chapter (entities)'])
  if (hasVault) entries.push(['revision', 'Save revision (Git commit)'])
  if (inFile && canSplit) entries.push(['split', split ? 'Close other pane' : 'Split view'])
  if (inFile) entries.push(['properties', 'Toggle document properties'], ['diff', 'Review changes (diff)'], ['draft', 'Return to draft'])
  entries.push(
    ['focus', 'Toggle focus mode', mod+shift+'F'],
    ['theme', 'Toggle dark mode', mod+shift+'D'],
    ['scene', 'Insert scene break', 'Enter ×2'],
    ...(!chapter ? [['chapter', 'Insert chapter heading', 'Enter ×3'] as Entry] : []),
    ['bold', 'Toggle bold', mod+'B'],
    ['italic', 'Toggle italic', mod+'I'],
    ['strike', 'Toggle strikethrough', mod+shift+'X'],
    ['quote', 'Blockquote', mod+shift+'.'],
    ['code', 'Toggle inline code', mod+'E'],
    ['undo', 'Undo', mod+'Z'],
    ['redo', 'Redo', mod+shift+'Z'],
    ['0', 'Paragraph', mod+alt+'0'],
    ['help', 'Show keyboard shortcuts'],
  )
  for (let i = 1; i <= 3; i++) entries.push([String(i), 'Heading '+i, mod+alt+i])

  const [shortcuts, setShortcuts] = useState(false)
  const [search, setSearch] = useState('')
  const [selected, setSelected] = useState(0)
  const active = useRef<HTMLDivElement>(null)
  const query = search.trim().toLowerCase()
  const source: Entry[] = shortcuts
    ? [['palette', 'Command palette', mod+shift+'P'], ...entries.filter(entry => entry[2])]
    : entries
  const matches = source.filter(([, label]) => Number.isFinite(score(label, query)))
    .sort((a, b) => score(a[1], query) - score(b[1], query))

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

  return <Modal id="palette" aria-label="Command palette" onCancel={close}>
    <input type="text" role="combobox" aria-label="Search commands" aria-controls="results"
      aria-expanded="true" aria-autocomplete="list" autoComplete="off" autoFocus
      aria-activedescendant={matches.length ? 'command-' + matches[selected][0] : undefined}
      placeholder={shortcuts ? 'Search keyboard shortcuts…' : 'Search commands…'}
      value={search} onChange={e => { setSearch(e.target.value); setSelected(0) }}
      onKeyDown={e => {
        if (e.nativeEvent.isComposing || !matches.length) return
        if (e.key === 'Enter') choose(matches[selected][0])
        else if (e.key === 'ArrowDown') setSelected((selected + 1) % matches.length)
        else if (e.key === 'ArrowUp') setSelected((selected + matches.length - 1) % matches.length)
        else return
        e.preventDefault()
      }} />
    <div id="results" role="listbox" aria-label="Commands">
      {!matches.length && 'No matching commands'}
      {matches.map(([action, label, shortcut], i) =>
        <div key={action} id={'command-' + action} role="option" aria-selected={i === selected}
          ref={i === selected ? active : null} onMouseDown={e => e.preventDefault()}
          onClick={() => choose(action)}>{label}<kbd>{shortcut}</kbd></div>)}
    </div>
    <small>{shortcuts ? 'Keyboard shortcuts' : '↑ ↓ Navigate　 ↵ Run'}　 Esc Close</small>
  </Modal>
}
