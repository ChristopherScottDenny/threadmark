import { flushSync } from 'react-dom'
import { useLayoutEffect, useRef } from 'react'
import type { HighlightMode } from './Focus'
import { desktop } from './useCommands'

export type ThemeChoice = 'default' | 'light' | 'dark' | 'nord-light' | 'nord-dark'

interface Props {
  typewriter: boolean
  theme: ThemeChoice
  chooseTheme: (theme: ThemeChoice) => void
  highlight: HighlightMode
  changeHighlight: (mode: HighlightMode) => void
  run: (action: string) => void
  close: () => void
}

export function Settings({ typewriter, theme, chooseTheme, highlight, changeHighlight, run, close }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => { dialog.current?.showModal() }, [])
  return <dialog ref={dialog} id="preferences" aria-labelledby="settings-title" onClose={close}>
    <form method="dialog"><button>Done</button></form>
    <h2 id="settings-title">Settings</h2>
    <h3>Writing</h3>
    <label>Typewriter scrolling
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
    <button onClick={() => {
      flushSync(close)
      document.getElementById('appearance')?.showPopover()
    }}>Writing typography…</button>
    {desktop && <>
      <h3>Language tools</h3>
      <button onClick={() => run('model')}>Entity recognition (NER)…</button>
      <p>Choose your proofing language in the file explorer.</p>
    </>}
    <h3>License</h3>
    <p>Threadmark is licensed under the GNU Affero General Public License v3.0 only. You may convey it under that license. It is provided without warranty. <a href="https://github.com/ChristopherScottDenny/threadmark/blob/main/LICENSE" target="_blank" rel="noreferrer">View the license</a>.</p>
  </dialog>
}
