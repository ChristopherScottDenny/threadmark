import license from '../LICENSE?raw'
import { flushSync } from 'react-dom'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { HighlightMode } from './Focus'
import { invoke } from '@tauri-apps/api/core'
import { desktop } from './useCommands'

export type ThemeChoice = 'default' | 'light' | 'dark' | 'nord-light' | 'nord-dark'

interface Props {
  health: React.ReactNode
  workspace: boolean
  typewriter: boolean
  theme: ThemeChoice
  chooseTheme: (theme: ThemeChoice) => void
  highlight: HighlightMode
  changeHighlight: (mode: HighlightMode) => void
  run: (action: string) => void
  close: () => void
}

function QuickStartFolder() {
  const [folder, setFolder] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  async function load(choose: boolean) {
    setLoading(true)
    try {
      setFolder(await invoke<string>('quick_start_folder', { choose }))
      setError('')
    } catch (reason) {
      setError(String(reason))
    } finally {
      setLoading(false)
    }
  }
  useEffect(() => { void load(false) }, [])
  return <>
    <h3>Quick Start</h3>
    <p>New untitled projects are saved in {folder || 'your project folder'}.</p>
    {error && <p role="alert">{error}</p>}
    <button disabled={loading} onClick={() => void load(true)}>Choose Quick Start folder…</button>
  </>
}

export function Settings({ health, workspace, typewriter, theme, chooseTheme, highlight, changeHighlight, run, close }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => { dialog.current?.showModal() }, [])
  return <dialog ref={dialog} id="preferences" aria-labelledby="settings-title" onClose={close}>
    <form method="dialog"><button>Done</button></form>
    <h2 id="settings-title">Settings</h2>
    {desktop && <QuickStartFolder />}
    {desktop && workspace && <>
      <h3>Story Bible</h3>
      <button onClick={() => run('templates')}>Story Bible templates…</button>
    </>}
    {health}
    <h3>Writing</h3>
    <label>Typewriter scrolling in Focus mode
      <input type="checkbox" checked={typewriter} onChange={() => run('typewriter')} />
    </label>
    <p>Keep the cursor centered as you type. {/Mac/.test(navigator.platform) ? '⌘⇧T' : 'Ctrl+Shift+T'}</p>
    <label>Focus mode highlight
      <select value={highlight} onChange={e => changeHighlight(e.target.value as HighlightMode)}>
        <option value="none">None</option>
        <option value="sentence">Sentence</option>
        <option value="paragraph">Paragraph</option>
        <option value="line">Line</option>
      </select>
    </label>
    <h3>Appearance</h3>
    <label>Theme
      <select value={theme} onChange={event => chooseTheme(event.target.value as ThemeChoice)}>
        <option value="default">Default</option>
        <option value="light">Crepe Light</option>
        <option value="dark">Crepe Dark</option>
        <option value="nord-light">Nord</option>
        <option value="nord-dark">Nord Dark</option>
      </select>
    </label>
    {workspace && <button onClick={() => {
      flushSync(close)
      document.getElementById('appearance')?.showPopover()
    }}>Writing typography…</button>}
    {desktop && <>
      <h3>Language tools</h3>
      <button onClick={() => run('model')}>Entity recognition (NER)…</button>
      <p>Choose your proofing language in the file explorer.</p>
    </>}
    <h3>License</h3>
    <p>Threadmark is licensed under the GNU Affero General Public License v3.0 only. You may convey it under that license. It is provided without warranty.</p>
    <details>
      <summary>View the license</summary>
      <pre tabIndex={0}>{license}</pre>
    </details>
    {desktop && <button onClick={() => run('about')}>About Threadmark and third-party licenses…</button>}
  </dialog>
}
