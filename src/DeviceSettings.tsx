import { useEffect, useState } from 'react'
import { invoke } from '@tauri-apps/api/core'
import type { VaultRegistry } from './types/vault'
import { addWord, changeDevice, delays, useDevicePreferences, zooms } from './devicePreferences'

const labels = {
  windowBounds: 'Remember window size and position',
  sidebars: 'Remember sidebar layout',
  quotes: 'Smart quotes and apostrophes',
  dash: 'Convert -- to an em dash (—)',
  ellipsis: 'Convert ... to an ellipsis (…)',
  marks: 'Show formatting marks',
  wordCount: 'Show word count',
  readingTime: 'Show estimated reading time',
  storyNames: 'Ignore Story Bible names and aliases',
}
function Toggle({ field }: { field: keyof typeof labels }) {
  const options = useDevicePreferences()
  return (
    <label>
      {labels[field]}
      <input
        type="checkbox"
        checked={options[field]}
        onChange={(e) => changeDevice({ [field]: e.target.checked })}
      />
    </label>
  )
}
export function GeneralOptions() {
  const options = useDevicePreferences()
  const [reopen, set] = useState<boolean>()
  const [error, report] = useState('')
  const [pending, busy] = useState(false)
  async function update(enabled?: boolean) {
    busy(true)
    try {
      const result = await invoke<VaultRegistry>('vault_registry', {
        request: enabled === undefined ? { action: 'list' } : { action: 'reopen', enabled },
      })
      set(result.reopen)
      report('')
      if (enabled !== undefined) window.dispatchEvent(new Event('vault-startup-change'))
    } catch (reason) {
      report(String(reason))
    } finally {
      busy(false)
    }
  }
  useEffect(() => {
    void update()
  }, [])
  return (
    <>
      <h3>Startup and saving</h3>
      <label>
        Reopen last vault at startup
        <input
          type="checkbox"
          disabled={pending || reopen === undefined}
          checked={reopen ?? false}
          onChange={(e) => void update(e.target.checked)}
        />
      </label>
      {error && <p role="alert">{error}</p>}
      <label>
        Autosave delay
        <select value={options.autosave} onChange={(e) => changeDevice({ autosave: Number(e.target.value) })}>
          {delays.map((ms) => (
            <option key={ms} value={ms}>
              {ms / 1000} {ms === 1000 ? 'second' : 'seconds'}
            </option>
          ))}
        </select>
      </label>
      <Toggle field="windowBounds" />
      <Toggle field="sidebars" />
    </>
  )
}
export function TypingOptions() {
  return (
    <>
      <h3>Typing</h3>
      <Toggle field="quotes" />
      <Toggle field="dash" />
      <Toggle field="ellipsis" />
      <Toggle field="marks" />
    </>
  )
}
export function DisplayOptions() {
  const options = useDevicePreferences()
  return (
    <>
      <label>
        Interface zoom
        <select value={options.zoom} onChange={(e) => changeDevice({ zoom: Number(e.target.value) })}>
          {zooms.map((n) => (
            <option key={n} value={n}>
              {n}%
            </option>
          ))}
        </select>
      </label>
      <Toggle field="wordCount" />
      <Toggle field="readingTime" />
    </>
  )
}
export function DictionaryOptions() {
  const { dictionary } = useDevicePreferences()
  const [word, setWord] = useState('')
  const value = word.trim()
  const duplicate = dictionary.some((w) => w.toLowerCase() === value.toLowerCase())
  return (
    <>
      <h3>On this device</h3>
      <Toggle field="storyNames" />
      <details className="personal-dictionary">
        <summary>Personal dictionary ({dictionary.length})</summary>
        <p>These words are accepted in every vault on this device.</p>
        <form
          onSubmit={(e) => {
            e.preventDefault()
            addWord(value)
            setWord('')
          }}
        >
          <input
            aria-label="New dictionary word"
            placeholder="Enter one word"
            value={word}
            onChange={(e) => setWord(e.target.value)}
          />
          <button disabled={!value || /\s/.test(value) || duplicate}>Add</button>
        </form>
        {duplicate && <p>Already in your dictionary.</p>}
        {dictionary.map((item) => (
          <div key={item}>
            {item}
            <button
              aria-label={'Remove ' + item}
              onClick={() => changeDevice({ dictionary: dictionary.filter((w) => w !== item) })}
            >
              Remove
            </button>
          </div>
        ))}
      </details>
    </>
  )
}
