import { useDevicePreferences } from './devicePreferences'
import { commandGroups, mod, palette } from './commands'
import { Appearance } from './Appearance'
import { invoke } from '@tauri-apps/api/core'
import { useState, useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import type { Document } from 'yaml'
import { canEdit, useFrontmatter, WritingGoal } from './WritingGoal'
import { chapterName, orderedFiles, title, words } from './Explorer'
import { desktop, macTitlebar } from './useCommands'
import type { Revision, VaultFile } from './types/vault'

interface HeaderProps {
  canBack: boolean
  canForward: boolean
  split: boolean
  canSplit: boolean
  hasVault: boolean
  file?: VaultFile
  jumpToScene: (index: number) => void
  scene: number
  sceneCount: number
  sceneTitles: string[]
  beat?: { pos: number; label: string }
  beats: { pos: number; label: string }[]
  jumpToBeat: (pos: number) => void
  files: VaultFile[]
  select: (file: VaultFile) => void
  timeline: boolean
  toggleTimeline: () => void
  explorer: boolean
  properties: boolean
  dark: boolean
  busy: boolean
  run: (id: string) => void
}

function navigateMenu(event: React.KeyboardEvent<HTMLDivElement>) {
  if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return
  event.preventDefault()
  const items = Array.from(event.currentTarget.querySelectorAll('button'))
  const i = items.indexOf(event.target as HTMLButtonElement)
  const index =
    event.key === 'Home'
      ? 0
      : event.key === 'End'
        ? items.length - 1
        : (i + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length
  items[index].focus()
}

interface BreadcrumbProps {
  id: string
  label: string
  current: string
  busy: boolean
  options: () => { key: string; label: string; current: boolean; choose: () => void }[]
}

function Breadcrumb({ id, label, current, busy, options }: BreadcrumbProps) {
  const [open, setOpen] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  const menu = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (!open) return
    const panel = menu.current!
    const bounds = trigger.current!.getBoundingClientRect()
    panel.style.left = Math.max(8, Math.min(bounds.left, innerWidth - panel.offsetWidth - 8)) + 'px'
    panel.style.top = bounds.bottom + 4 + 'px'
    panel.querySelector<HTMLButtonElement>('[aria-current]')?.focus()
  }, [open])
  return (
    <>
      <button
        id={id}
        ref={trigger}
        disabled={busy}
        popoverTarget={id + '-menu'}
        aria-label={`${label} · ${current}`}
        title={current}
        className="crumb"
      >
        <span>{current}</span>
      </button>
      <div
        id={id + '-menu'}
        ref={menu}
        className="crumb-menu"
        popover="auto"
        role="group"
        aria-label={label}
        onToggle={(event) => setOpen(event.newState === 'open')}
        onKeyDown={navigateMenu}
      >
        {open &&
          options().map((item) => (
            <button
              key={item.key}
              disabled={busy}
              aria-current={item.current || undefined}
              onClick={() => {
                menu.current?.hidePopover()
                item.choose()
              }}
            >
              {item.label}
            </button>
          ))}
      </div>
    </>
  )
}

function PanelIcon({ right = false, bottom = false }) {
  return (
    <svg
      width="19"
      height="17"
      viewBox="0 0 20 18"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.4"
      aria-hidden="true"
    >
      <rect x="1" y="1" width="18" height="16" rx="3" />
      <path
        fill="currentColor"
        stroke="none"
        transform={right ? 'translate(20 0) scale(-1 1)' : undefined}
        d={bottom ? 'M1 11h18v3a3 3 0 0 1-3 3H4a3 3 0 0 1-3-3Z' : 'M7 1H4a3 3 0 0 0-3 3v10a3 3 0 0 0 3 3h3Z'}
      />
    </svg>
  )
}

export function WriterHeader({
  canBack,
  canForward,
  split,
  canSplit,
  hasVault,
  file,
  files,
  select,
  jumpToScene,
  scene,
  sceneCount,
  sceneTitles,
  beat,
  beats,
  jumpToBeat,
  timeline,
  toggleTimeline,
  explorer,
  properties,
  dark,
  busy,
  run,
}: HeaderProps) {
  const menu = useRef<HTMLDivElement>(null)
  const groups = commandGroups({ desktop, hasVault, inFile: !!file, split, canSplit })
  const actions = {
    'Commands and search': [
      palette,
      ...groups.File.filter(([id]) => id === 'find' || id.startsWith('search')),
    ],
    Vault: groups.File.filter(([id]) =>
      ['create', 'open', 'vaults', 'close-vault', 'quick-start'].includes(id),
    ),
    Document: groups.File.filter(
      ([id]) =>
        id !== 'find' &&
        !id.startsWith('search') &&
        !['create', 'open', 'vaults', 'close-vault', 'quick-start'].includes(id),
    ),
    'View and settings': [
      ...groups.Help.filter(([id]) => id === 'guide' || id === 'about'),
      ...groups.Settings.filter(([id]) => id !== 'model'),
      ...groups.View.filter(([id]) => id === 'focus' || id === 'theme'),
    ],
  }

  useEffect(() => {
    function focusFirst(event: Event) {
      if ((event as ToggleEvent).newState === 'open') menu.current?.querySelector('button')?.focus()
    }
    const element = menu.current
    if (!element) return
    element.addEventListener('toggle', focusFirst)
    return () => element.removeEventListener('toggle', focusFirst)
  }, [])

  return (
    <header id="writer-header" data-tauri-drag-region={macTitlebar ? 'deep' : undefined}>
      <div>
        {hasVault && (
          <>
            <button
              aria-label="Back"
              title={`Back (${mod}[)`}
              disabled={busy || !canBack}
              onClick={() => run('back')}
            >
              <svg
                width="16"
                height="16"
                viewBox="0 0 16 16"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.6"
                aria-hidden="true"
              >
                <path d="M11 2 5 8l6 6" />
              </svg>
            </button>
            <button
              aria-label="Forward"
              title={`Forward (${mod}])`}
              disabled={busy || !canForward}
              onClick={() => run('forward')}
            >
              <svg
                width="16"
                height="16"
                viewBox="0 0 16 16"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.6"
                aria-hidden="true"
              >
                <path d="m5 2 6 6-6 6" />
              </svg>
            </button>
          </>
        )}
      </div>
      <div className="breadcrumbs">
        {file?.path.startsWith('Chapters/') ? (
          <Breadcrumb
            key={file.path}
            id="document-title"
            label="Chapters"
            current={chapterName(file)}
            busy={busy}
            options={() =>
              orderedFiles(files.filter((item) => item.path.startsWith('Chapters/'))).map((item) => ({
                key: item.path,
                label: chapterName(item),
                current: item.path === file.path,
                choose: () => (item.path === file.path ? jumpToScene(0) : select(item)),
              }))
            }
          />
        ) : (
          <strong id="document-title" title={file?.path}>
            {file ? title(file) : desktop ? 'Select a file' : 'Local draft'}
          </strong>
        )}
        {sceneCount > 0 && sceneTitles.length > 0 && (
          <>
            <span aria-hidden="true">›</span>
            <Breadcrumb
              id="scene-title"
              label="Scenes"
              current={sceneTitles[scene - 1] || `Scene ${scene}`}
              busy={busy}
              options={() =>
                Array.from({ length: sceneCount }, (_, i) => ({
                  key: String(i),
                  label: sceneTitles[i] || `Scene ${i + 1}`,
                  current: scene === i + 1,
                  choose: () => jumpToScene(i),
                }))
              }
            />
          </>
        )}
        {beat && (
          <>
            <span aria-hidden="true">›</span>
            <Breadcrumb
              id="beat-title"
              label="Beats"
              current={beat.label}
              busy={busy}
              options={() =>
                beats.map((item) => ({
                  key: String(item.pos),
                  label: item.label,
                  current: item.pos === beat.pos,
                  choose: () => jumpToBeat(item.pos),
                }))
              }
            />
          </>
        )}
      </div>
      <div className="header-actions">
        {file && canSplit && (
          <button
            disabled={busy}
            aria-pressed={split}
            onClick={() => run('split')}
            title={split ? 'Close other pane' : 'Split view'}
            aria-label={split ? 'Close other pane' : 'Split view'}
          >
            <svg
              width="19"
              height="17"
              viewBox="0 0 20 18"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.4"
              aria-hidden="true"
            >
              <rect x="1" y="1" width="18" height="16" rx="3" />
              <path d="M10 1v16" />
            </svg>
          </button>
        )}
        <Appearance />
        {!desktop && (
          <button
            id="more"
            aria-label="More actions"
            title="More actions"
            popoverTarget="actions"
            disabled={busy}
          >
            <svg width="20" height="16" fill="currentColor" aria-hidden="true">
              {[3, 10, 17].map((x) => (
                <circle key={x} cx={x} cy="8" r="1.6" />
              ))}
            </svg>
          </button>
        )}
        {desktop && (
          <button
            id="toggle-explorer"
            aria-label="Toggle file explorer"
            aria-controls="explorer"
            aria-expanded={explorer}
            onClick={() => run('explorer')}
            title={`File explorer (${mod}\\)`}
          >
            <PanelIcon />
          </button>
        )}
        {hasVault && (
          <button
            id="toggle-timeline"
            aria-expanded={timeline}
            aria-controls="plot"
            title="Story Timeline"
            aria-label="Toggle Story Timeline"
            onClick={toggleTimeline}
          >
            <PanelIcon bottom />
          </button>
        )}
        {file && (
          <button
            id="toggle-properties"
            aria-expanded={properties}
            aria-controls="properties"
            title="Document properties"
            aria-label="Toggle document properties"
            onClick={() => run('properties')}
          >
            <PanelIcon right />
          </button>
        )}
      </div>
      {!desktop && (
        <div
          id="actions"
          ref={menu}
          popover="auto"
          role="group"
          aria-label="Document actions"
          onKeyDown={navigateMenu}
        >
          {Object.entries(actions).map(
            ([name, group]) =>
              group.length > 0 && (
                <div key={name} role="group" aria-label={name}>
                  <h3>{name}</h3>
                  {group.map(([id, label, key]) => (
                    <button key={id} id={id === 'palette' ? 'commands' : id} onClick={() => run(id)}>
                      {id === 'theme' ? (dark ? 'Light mode' : 'Dark mode') : label}
                      {key && <kbd>{key}</kbd>}
                    </button>
                  ))}
                </div>
              ),
          )}
        </div>
      )}
    </header>
  )
}

interface FooterProps {
  ner?: React.ReactNode
  database?: React.ReactNode
  file?: VaultFile
  metadata: Document | null
  updateGoal?: (value: Document) => void
  busy: boolean
  count: number
  historyIndex: number | null
  review: (id: string) => void
  wpm?: number
  status: string
  failed: boolean
  discard: () => void
}

type HistoryProps = { index: number; review: FooterProps['review'] }

export function RevisionList({ index, review }: HistoryProps) {
  const [items, setItems] = useState<Revision[]>([])
  const [message, setMessage] = useState('Loading history…')
  useEffect(() => {
    let active = true
    void invoke<Revision[]>('file_history', { index })
      .then((rows) => {
        if (!active) return
        setItems(rows)
        setMessage(rows.length ? '' : 'No Git revisions for this file yet.')
      })
      .catch((error) => {
        if (active) setMessage(String(error))
      })
    return () => {
      active = false
    }
  }, [index])
  return (
    <>
      {message && <p role="status">{message}</p>}
      {items.map((item) => (
        <button key={item.id} onClick={() => review(item.id)}>
          <code>{item.id.slice(0, 7)}</code> {item.summary}
        </button>
      ))}
    </>
  )
}

function SavedHistory(props: HistoryProps) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button id="file-status" popoverTarget="saved-history" title="Show revision history">
        Saved
      </button>
      <section
        id="saved-history"
        className="footer-panel"
        popover="auto"
        aria-label="Revision history"
        onToggle={(event) => setOpen(event.newState === 'open')}
      >
        <strong>Revision history</strong>
        {open && <RevisionList {...props} />}
      </section>
    </>
  )
}

function Goal({
  label,
  value,
  target,
  unit,
}: {
  label: string
  value: number
  target: number
  unit: string
}) {
  const percent = Math.min(100, (value / target) * 100)
  const display = percent > 0 && percent < 0.1 ? '<0.1' : (Math.floor(percent * 10) / 10).toLocaleString()
  return (
    <div className="summary-goal">
      <div>
        {label} · {target.toLocaleString()} {unit} <strong>{display}%</strong>
      </div>
      <progress aria-label={label} max={target} value={Math.min(value, target)} />
    </div>
  )
}

export function StatusBar({
  ner,
  database,
  file,
  metadata,
  updateGoal,
  busy,
  count,
  wpm = 240,
  status,
  failed,
  discard,
  historyIndex,
  review,
}: FooterProps) {
  const doc = useFrontmatter(file?.frontmatter, metadata)
  const [open, setOpen] = useState(false)
  const goals = useMemo(() => {
    if (!file?.path.startsWith('Chapters/')) return {}
    function target(key: string) {
      const raw = doc.getIn(['writing_goals', key])
      const value = typeof raw === 'bigint' || typeof raw === 'number' ? Number(raw) : 0
      return Number.isSafeInteger(value) && value > 0 ? value : undefined
    }
    return { words: target('words'), seconds: target('reading_time_seconds') }
  }, [file, doc])
  const { wordCount, readingTime } = useDevicePreferences()
  const seconds = (count * 60) / wpm
  return (
    <footer>
      <div className="save-state">
        {historyIndex !== null && file && status === 'Saved' ? (
          <SavedHistory key={file.path} index={historyIndex} review={review} />
        ) : (
          <span id={file ? 'file-status' : 'status'} role="status" className={failed ? 'error' : ''}>
            {status}
          </span>
        )}
        {database}
        {failed && file && (
          <button id="discard" onClick={discard}>
            Discard edits
          </button>
        )}
      </div>
      <button id="count" popoverTarget="writing-summary" title="Show writing summary">
        {wordCount ? words(count) : 'Writing summary'}
      </button>
      <section
        id="writing-summary"
        className="footer-panel"
        popover="auto"
        aria-label="Writing summary"
        onToggle={(event) => setOpen(event.newState === 'open')}
      >
        <strong>Writing summary</strong>
        <p>
          {wordCount && words(count)}
          {wordCount && readingTime && ' · '}
          {readingTime && (
            <span id="reading-time" title={`Estimated reading time at ${wpm} words per minute`}>
              {Math.ceil(seconds / 60)} min read
            </span>
          )}
        </p>
        {goals.words && <Goal label="Word goal" target={goals.words} value={count} unit="words" />}
        {!goals.words && goals.seconds && (
          <Goal label="Reading goal" target={goals.seconds} value={seconds} unit="sec" />
        )}
        {open &&
          updateGoal &&
          (canEdit(doc, true) ? (
            <div className="summary-editor" inert={busy}>
              <WritingGoal key={file?.path} doc={doc} wpm={wpm} update={updateGoal} />
            </div>
          ) : (
            <p>Check the chapter’s YAML before editing goals.</p>
          ))}
        {!file?.path.startsWith('Chapters/') && <p>Goals are available for vault chapters.</p>}
      </section>
      {ner}
    </footer>
  )
}
