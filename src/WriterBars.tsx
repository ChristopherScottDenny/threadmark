import { Appearance } from './Appearance'
import { useEffect, useMemo, useRef } from 'react'
import { parseDocument, type Document } from 'yaml'
import { title, words } from './Explorer'
import { desktop } from './useCommands'
import type { VaultFile } from './types/vault'

interface HeaderProps {
  hasVault: boolean
  file?: VaultFile
  explorer: boolean
  properties: boolean
  dark: boolean
  busy: boolean
  run: (id: string) => void
}

function SidebarIcon({ right = false }) {
  return <svg width="19" height="17" viewBox="0 0 20 18" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true">
    <rect x="1" y="1" width="18" height="16" rx="3"/>
    <path d={right ? 'M13 1v16' : 'M7 1v16'}/>
  </svg>
}

export function WriterHeader({ hasVault, file, explorer, properties, dark, busy, run }: HeaderProps) {
  const menu = useRef<HTMLDivElement>(null)
  const mac = /Mac/.test(navigator.platform)
  const mod = mac ? '⌘' : 'Ctrl+'
  const shift = mac ? '⇧' : 'Shift+'
  const actions: [string, string, string?][] = [
    ['palette', 'Command palette', mod + shift + 'P'],
  ]
  if (desktop) actions.push(['create', 'Create vault'], ['open', 'Open vault', mod + 'O'], ['files', 'Switch file', mod + 'P'])
  actions.push(['save', 'Save', mod + 'S'])
  if (hasVault) actions.push(['revision', 'Save revision…'])
  if (file) actions.push(['diff', 'Review changes'], ['draft', 'Return to draft'])
  if (desktop) actions.push(['model', 'Entity model settings'])
  actions.push(['settings', 'Settings…'])
  actions.push(['focus', 'Focus mode', mod + shift + 'F'])
  actions.push(['theme', dark ? 'Light mode' : 'Dark mode', mod + shift + 'D'])

  useEffect(() => {
    function focusFirst(event: Event) {
      if ((event as ToggleEvent).newState === 'open') menu.current?.querySelector('button')?.focus()
    }
    const element = menu.current!
    element.addEventListener('toggle', focusFirst)
    return () => element.removeEventListener('toggle', focusFirst)
  }, [])

  const number = file?.path.startsWith('Chapters/') && file.navigation.position
  return <header id="writer-header">
    <div>
      {desktop && <button id="toggle-explorer" aria-label="Toggle file explorer" aria-controls="explorer"
        aria-expanded={explorer} onClick={() => run('explorer')} title={`File explorer (${mod}\\)`}>
        <SidebarIcon />
      </button>}
    </div>
    <strong id="document-title" title={file?.path}>
      {file ? (number && title(file) !== `Chapter ${number}` ? `Chapter ${number} · ` : '') + title(file) : 'Local draft'}
    </strong>
    <div className="header-actions">
      {file && <button id="toggle-properties" aria-expanded={properties} aria-controls="properties"
        title="Document properties" aria-label="Toggle document properties" onClick={() => run('properties')}>
        <SidebarIcon right />
      </button>}
      <Appearance />
      <button id="more" aria-label="More actions" title="More actions" popoverTarget="actions" disabled={busy}>
        <svg width="20" height="16" fill="currentColor" aria-hidden="true">
          {[3,10,17].map(x => <circle key={x} cx={x} cy="8" r="1.6"/>)}
        </svg>
      </button>
    </div>
    <div id="actions" ref={menu} popover="auto" role="group" aria-label="Document actions"
      onKeyDown={event => {
        if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return
        event.preventDefault()
        const items = Array.from(event.currentTarget.querySelectorAll('button'))
        const i = items.indexOf(event.target as HTMLButtonElement)
        const index = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1 :
          (i + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length
        items[index].focus()
      }}>
      {actions.map(([id, label, key]) => <button key={id} id={id === 'palette' ? 'commands' : id} onClick={() => run(id)}>
        {label}{key && <kbd>{key}</kbd>}
      </button>)}
    </div>
  </header>
}

interface FooterProps {
  database?: React.ReactNode
  file?: VaultFile
  metadata: Document | null
  count: number
  wpm?: number
  status: string
  failed: boolean
  discard: () => void
}

export function StatusBar({ database, file, metadata, count, wpm = 240, status, failed, discard }: FooterProps) {
  const goal = useMemo(() => {
    if (!file?.path.startsWith('Chapters/')) return
    const doc = metadata ?? parseDocument(file.frontmatter ?? '')
    const raw = doc.getIn(['writing_goals', 'words'])
    const target = typeof raw === 'bigint' || typeof raw === 'number' ? Number(raw) : 0
    return Number.isSafeInteger(target) && target > 0 ? target : undefined
  }, [file, metadata])
  const minutes = Math.ceil(count / wpm)
  return <footer>
    <div className="save-state">
      <span id={file ? 'file-status' : 'status'} role="status" className={failed ? 'error' : ''}>{status}</span>
      {database}
      {failed && file && <button id="discard" onClick={discard}>Discard edits</button>}
    </div>
    <div className="word-progress">
      <span id="count">{goal ? `${count.toLocaleString()} / ${words(goal)}` : words(count)}</span>
      {goal && <progress aria-label="Chapter word goal" max={goal} value={Math.min(count, goal)} />}
    </div>
    <span id="reading-time" title={`Estimated reading time at ${wpm} words per minute`}>
      {minutes} min read
    </span>
  </footer>
}
