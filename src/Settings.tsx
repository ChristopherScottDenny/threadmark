import { flushSync } from 'react-dom'
import { useLayoutEffect, useRef } from 'react'
import type { HighlightMode } from './Focus'
import { desktop } from './useCommands'

interface Props {
  typewriter: boolean
  dark: boolean
  highlight: HighlightMode
  changeHighlight: (mode: HighlightMode) => void
  run: (action: string) => void
  close: () => void
}

export function Settings({ typewriter, dark, highlight, changeHighlight, run, close }: Props) {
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
    <label>Dark mode
      <input type="checkbox" checked={dark} onChange={() => run('theme')} />
    </label>
    <button onClick={() => {
      flushSync(close)
      document.getElementById('appearance')?.showPopover()
    }}>Writing typography…</button>
    {desktop && <>
      <h3>Language tools</h3>
      <button onClick={() => run('model')}>Entity model settings…</button>
      <p>Choose your proofing language in the file explorer.</p>
    </>}
  </dialog>
}
