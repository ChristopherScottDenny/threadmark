import { savePreference, usePreferences } from './preferences'
import type { Highlights } from './entityLinks'
import { delays, liveKey, LiveAnalysis, readDelay, settingsChanged } from './liveAnalysis'
import { NerSettings } from './NerSettings'
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { invoke } from '@tauri-apps/api/core'
import type { Node } from '@milkdown/kit/prose/model'
import type { Analysis, ModelStatus } from './types/vault'
import type { EditorHandle } from './EditorPane'
import { Modal } from './Modal'

export function useAnalysis(
  index: number | null,
  reloadVersion: number,
  editor: RefObject<EditorHandle | null>,
  live: { delay: number },
) {
  const [highlights, setHighlights] = useState<Highlights>()
  const [result, setResult] = useState<Analysis>()
  const [error, setError] = useState('')
  const [phase, setPhase] = useState<'idle' | 'pending' | 'running'>('idle')
  const running = phase === 'running'
  const [stale, setStale] = useState(false)
  const analyzed = useRef<Node | null>(null)
  const request = useRef(0)
  const invalidate = () => {
    request.current++
  }

  const schedule = useRef<(() => void) | undefined>(undefined)
  const cancel = useRef<(() => void) | undefined>(undefined)

  useLayoutEffect(() => {
    request.current++
    analyzed.current = null
    setHighlights(undefined)
    setResult(undefined)
    setPhase('idle')
    setStale(false)
    setError('')
    if (!live.delay || index === null) return
    const scanner = new LiveAnalysis()
    let timer: number | undefined
    let pending: Promise<Analysis> | undefined
    cancel.current = () => window.clearTimeout(timer)
    schedule.current = () => {
      const id = ++request.current
      setPhase('pending')
      setError('')
      window.clearTimeout(timer)
      timer = window.setTimeout(async () => {
        // Coalesce edits while the previous batch is still in flight.
        if (pending) await pending.catch(() => {})
        const doc = editor.current?.view.state.doc
        if (!doc || id !== request.current) return
        try {
          setPhase('running')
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
        } finally {
          pending = undefined
          if (id === request.current) setPhase('idle')
        }
      }, live.delay)
    }
    schedule.current()
    return () => {
      invalidate()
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
    setPhase('running')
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
      if (id === request.current) setPhase('idle')
    }
  }
  const status = running
    ? 'Analyzing…'
    : error
      ? 'Error'
      : !live.delay
        ? 'Manual'
        : phase === 'pending' || !result || stale
          ? 'Pending'
          : 'Ready'
  return { result, error, running, stale, analyze, check, highlights, live: !!live.delay, status }
}

export function AnalysisStatus({
  analysis,
  open,
}: {
  analysis: ReturnType<typeof useAnalysis>
  open: () => void
}) {
  const { status, result, error } = analysis
  const engine = result ? (result.gliner ? 'GLiNER + dictionary' : 'Dictionary only') : ''
  const hint = [error, engine, result?.warning, 'Open Entities'].filter(Boolean).join(' · ')
  return (
    <button id="ner-status" data-state={status} title={hint} aria-controls="properties" onClick={open}>
      <span aria-live="polite">NER {status}</span>
    </button>
  )
}

export function ModelSettings({ open, close }: { open: boolean; close: () => void }) {
  const [status, setStatus] = useState<ModelStatus>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (!open || busy) return
    let active = true
    invoke<ModelStatus>('model_status').then(
      (value) => {
        if (active) setStatus(value)
      },
      (reason) => {
        if (active) setError(String(reason))
      },
    )
    return () => {
      active = false
    }
  }, [open, busy])
  async function install() {
    setBusy(true)
    setError('')
    try {
      setStatus(await invoke<ModelStatus>('install_model'))
      window.dispatchEvent(new Event(settingsChanged))
    } catch (reason) {
      setError(String(reason))
    } finally {
      setBusy(false)
    }
  }
  const delay = usePreferences().data?.effective.analysis.delay_ms
  if (!open) return null
  return (
    <Modal id="model-settings" aria-labelledby="model-heading" onCancel={close}>
      <h2 id="model-heading">Entity model settings</h2>
      <p>
        The built-in dictionary uses Story Bible names and aliases. GLiNER Small v2.1 also recognizes
        unfamiliar characters and places.
      </p>
      <label>
        Live chapter analysis
        <select
          key={delay}
          defaultValue={readDelay()}
          onChange={(event) => {
            if (delay !== undefined)
              return savePreference({
                section: 'analysis',
                key: 'delay_ms',
                value: Number(event.target.value),
              })
            localStorage.setItem(liveKey, event.target.value)
            window.dispatchEvent(new Event(settingsChanged))
          }}
        >
          {delays.map((ms) => (
            <option key={ms} value={ms}>
              {ms ? `After ${ms / 1000} s idle` : 'Manual only'}
            </option>
          ))}
        </select>
      </label>
      <NerSettings busy={busy} />
      <h3>Managed model</h3>
      <p>
        Download once from Hugging Face into Threadmark’s local app data. Analysis runs offline. Your writing
        stays on this computer.
      </p>
      {status && (
        <p role="status">
          {!status.runtime
            ? 'Bundled ONNX Runtime unavailable.'
            : busy
              ? 'Downloading and verifying model… You can close this window and keep writing.'
              : status.installed
                ? 'GLiNER installed'
                : 'Managed model not installed'}
        </p>
      )}
      {error && <p role="alert">{error}</p>}
      <div className="revision-buttons">
        <button onClick={close}>Close</button>
        {status?.runtime && (
          <button className="primary" disabled={busy} onClick={install}>
            {status.installed ? 'Reinstall' : 'Download'} GLiNER · 192 MB
          </button>
        )}
      </div>
    </Modal>
  )
}
