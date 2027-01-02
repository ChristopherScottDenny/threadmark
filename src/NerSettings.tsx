import { settingsChanged } from './liveAnalysis'
import { useEffect, useState, type FormEvent } from 'react'
import { invoke } from '@tauri-apps/api/core'
import type { EntityExtractionSettings, NerPreferences } from './types/vault'

export function NerSettings({ busy }: { busy: boolean }) {
  const [preferences, setPreferences] = useState<NerPreferences>()
  const [error, setError] = useState('')
  useEffect(() => {
    let active = true
    invoke<NerPreferences>('ner_settings').then(
      (data) => {
        if (active) setPreferences(data)
      },
      (reason) => {
        if (active) setError(String(reason))
      },
    )
    return () => {
      active = false
    }
  }, [])
  if (error) return <p role="alert">Could not read settings.toml. {error}</p>
  if (!preferences) return <p>Loading NER settings…</p>
  return <NerForm {...preferences} busy={busy} />
}

function NerForm({ configured, managed, busy }: NerPreferences & { busy: boolean }) {
  const initial = configured ?? managed
  const [backend, setBackend] = useState(initial.backend)
  const [model, setModel] = useState(initial.model_path ?? managed.model_path ?? '')
  const [tokenizer, setTokenizer] = useState(initial.tokenizer_path ?? managed.tokenizer_path ?? '')
  const [runtime, setRuntime] = useState(initial.ort_library_path ?? '')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState(false)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const fields = new FormData(event.currentTarget)
    const labels = String(fields.get('labels'))
      .split(',')
      .map((label) => label.trim())
      .filter(Boolean)
    if (!labels.length) return setError('Enter at least one label.')
    const settings: EntityExtractionSettings = {
      backend,
      labels: [...new Set(labels)],
      minimum_confidence: Number(fields.get('confidence')),
      model_path: model.trim() || null,
      tokenizer_path: tokenizer.trim() || null,
      ort_library_path: runtime.trim() || null,
    }
    setSaving(true)
    setError('')
    try {
      await invoke('save_ner_settings', { settings })
      window.dispatchEvent(new Event(settingsChanged))
      setSaved(true)
    } catch (reason) {
      setError(String(reason))
    } finally {
      setSaving(false)
    }
  }

  return (
    <form id="ner-options" onSubmit={submit} onChange={() => setSaved(false)}>
      <label>
        NER backend
        <select
          value={backend}
          onChange={(e) => setBackend(e.target.value as EntityExtractionSettings['backend'])}
        >
          <option value="dictionary">Dictionary only</option>
          <option value="gliner">GLiNER + dictionary</option>
        </select>
      </label>
      {!configured && !saved && <small>Until you save, Threadmark uses GLiNER when installed.</small>}
      <div hidden={backend !== 'gliner'}>
        <label>
          Entity labels
          <input name="labels" defaultValue={initial.labels.join(', ')} required={backend === 'gliner'} />
        </label>
        <small>Separate labels with commas, e.g. person, place, organization.</small>
        <label>
          Minimum confidence
          <input
            type="number"
            name="confidence"
            min="0"
            max="1"
            step="any"
            required
            defaultValue={initial.minimum_confidence}
          />
        </label>
        <small>Use 0–1. Higher values return fewer matches.</small>
        <details
          open={
            !!configured &&
            (model !== managed.model_path || tokenizer !== managed.tokenizer_path || !!runtime)
          }
        >
          <summary>Model and runtime paths</summary>
          <label>
            ONNX model
            <input value={model} onChange={(e) => setModel(e.target.value)} />
          </label>
          <label>
            Tokenizer JSON
            <input value={tokenizer} onChange={(e) => setTokenizer(e.target.value)} />
          </label>
          <label>
            ONNX Runtime library
            <input
              value={runtime}
              onChange={(e) => setRuntime(e.target.value)}
              placeholder="Bundled runtime"
            />
          </label>
          <small>
            Only use a trusted library. Restart after changing it. ORT_DYLIB_PATH takes precedence.
          </small>
          <button
            type="button"
            onClick={() => {
              setModel(managed.model_path ?? '')
              setTokenizer(managed.tokenizer_path ?? '')
              setRuntime('')
              setSaved(false)
            }}
          >
            Use bundled runtime and managed model paths
          </button>
        </details>
      </div>
      {error && <p role="alert">{error}</p>}
      {saved && <p role="status">Saved to settings.toml. Run analysis again to refresh results.</p>}
      <button type="submit" disabled={busy || saving}>
        Save NER settings
      </button>
    </form>
  )
}
