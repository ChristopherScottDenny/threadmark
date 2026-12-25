import { Appearance } from './Appearance'
import { invoke } from '@tauri-apps/api/core'
import { useState, useEffect, useMemo, useRef } from 'react'
import { parseDocument, type Document } from 'yaml'
import { title, words } from './Explorer'
import { desktop } from './useCommands'
import type { Revision, VaultFile } from './types/vault'

interface HeaderProps {
  split: boolean
  canSplit: boolean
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

export function WriterHeader({ split, canSplit, hasVault, file, explorer, properties, dark, busy, run }: HeaderProps) {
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
      {file && canSplit && <button disabled={busy} aria-pressed={split} onClick={() => run('split')}
        title={split ? 'Close other pane' : 'Split view'} aria-label={split ? 'Close other pane' : 'Split view'}>
        <svg width="19" height="17" viewBox="0 0 20 18" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true">
          <rect x="1" y="1" width="18" height="16" rx="3" />
          <path d="M10 1v16" />
        </svg>
      </button>}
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
  historyIndex: number | null
  review: (id: string) => void
  wpm?: number
  status: string
  failed: boolean
  discard: () => void
}

function SavedHistory({ index, review }: { index: number, review: FooterProps['review'] }) {
  const [items, setItems] = useState<Revision[]>([])
  const [message, setMessage] = useState('')
  const request = useRef(0)
  function load() {
    const id = ++request.current
    setMessage('Loading history…')
    setItems([])
    void invoke<Revision[]>('file_history', { index }).then(rows => {
      if (id !== request.current) return
      setItems(rows)
      setMessage(rows.length ? '' : 'No Git revisions for this file yet.')
    }).catch(error => { if (id === request.current) setMessage(String(error)) })
  }
  return <>
    <button id="file-status" popoverTarget="saved-history" title="Show revision history"
      onClick={() => { if (!document.querySelector('#saved-history:popover-open')) load() }}>Saved</button>
    <section id="saved-history" className="footer-panel" popover="auto" aria-label="Revision history">
      <strong>Revision history</strong>
      {message && <p role="status">{message}</p>}
      {items.map(item => <button key={item.id} onClick={() => review(item.id)}>
        <code>{item.id.slice(0, 7)}</code> {item.summary}
      </button>)}
    </section>
  </>
}

function Goal({ label, value, target, unit }: { label: string, value: number, target: number, unit: string }) {
  const percent = Math.min(100, value / target * 100)
  const display = percent > 0 && percent < 0.1 ? '<0.1' : (Math.floor(percent * 10) / 10).toLocaleString()
  return <div className="summary-goal">
    <div>{label} · {target.toLocaleString()} {unit} <strong>{display}%</strong></div>
    <progress aria-label={label} max={target} value={Math.min(value, target)} />
  </div>
}

export function StatusBar({ database, file, metadata, count, wpm = 240, status, failed, discard, historyIndex, review }: FooterProps) {
  const goals = useMemo(() => {
    if (!file?.path.startsWith('Chapters/')) return {}
    const doc = metadata ?? parseDocument(file.frontmatter ?? '')
    function target(key: string) {
      const raw = doc.getIn(['writing_goals', key])
      const value = typeof raw === 'bigint' || typeof raw === 'number' ? Number(raw) : 0
      return Number.isSafeInteger(value) && value > 0 ? value : undefined
    }
    return { words: target('words'), seconds: target('reading_time_seconds') }
  }, [file, metadata])
  const seconds = count * 60 / wpm
  return <footer>
    <div className="save-state">
      {historyIndex !== null && file && status === 'Saved'
        ? <SavedHistory key={file.path} index={historyIndex} review={review} />
        : <span id={file ? 'file-status' : 'status'} role="status" className={failed ? 'error' : ''}>{status}</span>}
      {database}
      {failed && file && <button id="discard" onClick={discard}>Discard edits</button>}
    </div>
    <button id="count" popoverTarget="writing-summary" title="Show writing summary">{words(count)}</button>
    <section id="writing-summary" className="footer-panel" popover="auto" aria-label="Writing summary">
      <strong>Writing summary</strong>
      <p>{words(count)} · <span id="reading-time" title={`Estimated reading time at ${wpm} words per minute`}>
        {Math.ceil(seconds / 60)} min read
      </span></p>
      {goals.words && <Goal label="Word goal" target={goals.words} value={count} unit="words" />}
      {goals.seconds && <Goal label="Reading goal" target={goals.seconds} value={seconds} unit="sec" />}
      {!goals.words && !goals.seconds && <p>{file?.path.startsWith('Chapters/')
        ? 'Set a goal in document properties.' : 'Goals are available for vault chapters.'}</p>}
    </section>
  </footer>
}
