import type { Highlights } from './entityLinks'
import { delays, liveKey, LiveAnalysis, readDelay, settingsChanged } from './liveAnalysis'
import { NerSettings } from './NerSettings'
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { invoke } from '@tauri-apps/api/core'
import type { Node } from '@milkdown/kit/prose/model'
import type { Analysis, ModelStatus } from './types/vault'
import type { EditorHandle } from './EditorPane'
import { Modal } from './Modal'

export function useAnalysis(index: number | null, reloadVersion: number, editor: RefObject<EditorHandle | null>, live: { delay: number }) {
  const [highlights, setHighlights] = useState<Highlights>()
  const [result, setResult] = useState<Analysis>()
  const [error, setError] = useState('')
  const [running, setRunning] = useState(false)
  const [stale, setStale] = useState(false)
  const analyzed = useRef<Node | null>(null)
  const request = useRef(0)

  const schedule = useRef<(() => void) | undefined>(undefined)
  const cancel = useRef<(() => void) | undefined>(undefined)

  useLayoutEffect(() => {
    request.current++
    analyzed.current = null
    setHighlights(undefined)
    setResult(undefined)
    setRunning(false)
    setStale(false)
    setError('')
    if (!live.delay || index === null) return
    const scanner = new LiveAnalysis()
    let timer: number | undefined
    let pending: Promise<Analysis> | undefined
    cancel.current = () => window.clearTimeout(timer)
    schedule.current = () => {
      const id = ++request.current
      setRunning(false)
      window.clearTimeout(timer)
      timer = window.setTimeout(async () => {
        // Coalesce edits while the previous batch is still in flight.
        if (pending) await pending.catch(() => {})
        const doc = editor.current?.view.state.doc
        if (!doc || id !== request.current) return
        try {
          pending = scanner.scan(index, doc)
          const next = await pending
          if (id !== request.current || doc !== editor.current?.view.state.doc) return
          analyzed.current = doc
          setHighlights(scanner.highlights)
          setResult(next)
          setStale(false)
          setError('')
        } catch (reason) {
          if (id === request.current) setError(String(reason))
        } finally { pending = undefined }
      }, live.delay)
    }
    schedule.current()
    return () => {
      request.current++
      cancel.current?.()
      schedule.current = cancel.current = undefined
    }
  }, [index, reloadVersion, editor, live])

  const check = useCallback(() => {
    schedule.current?.()
    if (analyzed.current) setStale(editor.current?.view.state.doc !== analyzed.current)
  }, [editor])

  async function analyze() {
    if (index === null || running) return
    const doc = editor.current?.view.state.doc
    if (!doc) return setError('The chapter is still loading. Try again in a moment.')
    cancel.current?.()
    const id = ++request.current
    setRunning(true)
    setError('')
    try {
      const text = doc.textBetween(0, doc.content.size, '\n\n', '\n')
      const next = await invoke<Analysis>('analyze_chapter', { index, text })
      if (id !== request.current) return
      analyzed.current = doc
      setResult(next)
      setStale(editor.current?.view.state.doc !== doc)
    } catch (reason) {
      if (id === request.current) setError(String(reason))
    } finally {
      if (id === request.current) setRunning(false)
    }
  }
  return { result, error, running, stale, analyze, check, highlights }
}

export function Entities({ analysis, settings, create }: {
  create: (name: string) => void
  analysis: ReturnType<typeof useAnalysis>
  settings: () => void
}) {
  const { result, error, stale, running, analyze } = analysis
  const findings = result?.findings ?? []
  const groups = [
    ['Characters', findings.filter(f => f.known && f.kind === 'person')],
    ['Places', findings.filter(f => f.known && f.kind === 'place')],
    ['Other known entities', findings.filter(f => f.known && !['person', 'place'].includes(f.kind))],
    ['New discoveries', findings.filter(f => !f.known)],
  ] as const
  return <section id="entities" aria-label="Chapter entities">
    <p>Find names and places in the current chapter, including unsaved edits.</p>
    <button onClick={analyze} disabled={running}>{running ? 'Analyzing…' : 'Analyze chapter'}</button>
    {error && <p role="alert">{error}</p>}
    {result && <>
      <p role="status">{stale ? 'Changes since last analysis' : 'Analysis complete'} · {result.gliner ? 'GLiNER + dictionary' : 'Dictionary only'}</p>
      {result.warning && <p role="alert">GLiNER unavailable. {result.warning}</p>}
      {!findings.length && <p>No entities found.</p>}
      {groups.map(([label, items]) => items.length > 0 && <section key={label} aria-label={label}>
        <h3>{label} · {items.length}</h3>
        {items.map(item => <div className="finding" key={item.kind + ':' + item.name}>
          <span>{item.name}{!item.known && <small>{item.kind === 'person' ? 'character' : item.kind}</small>}</span>
          {!item.known && <button disabled={running || stale} onClick={() => create(item.name)}>Create sheet</button>}
          <span title="Mentions">{item.count}</span>
        </div>)}
      </section>)}
    </>}
    <button className="model-link" onClick={settings}>Entity model settings</button>
  </section>
}

export function ModelSettings({ open, close }: { open: boolean, close: () => void }) {
  const [status, setStatus] = useState<ModelStatus>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (!open || busy) return
    let active = true
    invoke<ModelStatus>('model_status').then(
      value => { if (active) setStatus(value) },
      reason => { if (active) setError(String(reason)) },
    )
    return () => { active = false }
  }, [open, busy])
  async function install() {
    setBusy(true)
    setError('')
    try {
      setStatus(await invoke<ModelStatus>('install_model'))
      window.dispatchEvent(new Event(settingsChanged))
    }
    catch (reason) { setError(String(reason)) }
    finally { setBusy(false) }
  }
  if (!open) return null
  return <Modal id="model-settings" aria-labelledby="model-heading" onCancel={close}>
    <h2 id="model-heading">Entity model settings</h2>
    <p>The built-in dictionary uses Story Bible names and aliases. GLiNER Small v2.1 also recognizes unfamiliar characters and places.</p>
    <label>Live chapter analysis
      <select defaultValue={readDelay()} onChange={event => {
        localStorage.setItem(liveKey, event.target.value)
        window.dispatchEvent(new Event(settingsChanged))
      }}>
        {delays.map(ms => <option key={ms} value={ms}>{ms ? `After ${ms / 1000} s idle` : 'Manual only'}</option>)}
      </select>
    </label>
    <NerSettings busy={busy} />
    <h3>Managed model</h3>
    <p>Download once from Hugging Face into Threadmark’s local app data. Analysis runs offline. Your writing stays on this computer.</p>
    {status && <p role="status">{!status.runtime ? 'Bundled ONNX Runtime unavailable.' :
      busy ? 'Downloading and verifying model… You can close this window and keep writing.' : status.installed ? 'GLiNER installed' : 'Managed model not installed'}</p>}
    {error && <p role="alert">{error}</p>}
    <div className="revision-buttons">
      <button onClick={close}>Close</button>
      {status?.runtime && <button className="primary" disabled={busy} onClick={install}>
        {status.installed ? 'Reinstall' : 'Download'} GLiNER · 192 MB
      </button>}
    </div>
  </Modal>
}
