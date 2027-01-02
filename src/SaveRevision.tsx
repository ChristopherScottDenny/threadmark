import { useEffect, useState } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { Modal } from './Modal'
import type { RevisionPreview } from './types/vault'

interface Props {
  vault: string
  close: () => void
}

export function SaveRevision({ vault, close }: Props) {
  const [preview, setPreview] = useState<RevisionPreview | null>()
  const [name, setName] = useState('')
  const [note, setNote] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState('')

  async function refresh(initialize = false) {
    setLoading(true)
    setError('')
    try {
      setPreview(await invoke<RevisionPreview | null>('preview_revision', { initialize }))
    } catch (reason) {
      setError(String(reason))
    } finally {
      setLoading(false)
    }
  }
  useEffect(() => {
    void refresh()
  }, [])

  async function save() {
    if (!preview?.files.length || !name.trim() || saving || loading || error) return
    setSaving(true)
    try {
      const message = [name.trim(), note.trim()].filter(Boolean).join('\n\n')
      setSaved(await invoke<string>('save_revision', { token: preview.token, message }))
    } catch (reason) {
      setError(String(reason))
    } finally {
      setSaving(false)
    }
  }

  const count = preview?.files.length ?? 0
  return (
    <Modal
      id="revision-dialog"
      aria-labelledby="revision-title"
      onCancel={(event) => {
        event.preventDefault()
        if (!saving) close()
      }}
    >
      <small>{vault} · Local history</small>
      <h2 id="revision-title">{saved ? 'Revision saved' : 'Save a revision'}</h2>
      {saved ? (
        <>
          <p>“{name.trim()}” is now in your local Git history.</p>
          <small>
            {count} {count === 1 ? 'file' : 'files'} · {saved.slice(0, 7)}
          </small>
          <div className="revision-buttons">
            <button autoFocus onClick={close}>
              Done
            </button>
          </div>
        </>
      ) : (
        <>
          {loading && <p role="status">Checking your vault…</p>}
          {error && <p role="alert">{error}</p>}
          {preview === null && !loading && !error && (
            <p>
              Start a local Git history for this vault to save named revisions. Your work stays on this
              computer.
            </p>
          )}
          {preview && !count && !loading && !error && (
            <p>You’re up to date. There are no manuscript changes to save.</p>
          )}
          {!!count && (
            <>
              <p>Save these changes together in one local Git commit.</p>
              <ul aria-label="Changes in this revision">
                {preview?.files.map((file) => (
                  <li key={file.path}>
                    <span>{file.path}</span>
                    <small>{file.change}</small>
                  </li>
                ))}
              </ul>
              <label>
                Revision name
                <input
                  autoFocus
                  placeholder="Reworked the opening scene"
                  value={name}
                  disabled={saving}
                  onChange={(e) => setName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.nativeEvent.isComposing) void save()
                  }}
                />
              </label>
              <label>
                What changed? (optional)
                <textarea
                  rows={3}
                  placeholder="I moved the reveal to the station so the reader learns it with Nolan."
                  disabled={saving}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                />
              </label>
            </>
          )}
          <div className="revision-buttons">
            <button disabled={saving} onClick={close}>
              {count || preview === null ? 'Cancel' : 'Close'}
            </button>
            {!loading && (error || preview) && (
              <button disabled={saving} onClick={() => refresh()}>
                Refresh
              </button>
            )}
            {preview === null && !error && !loading && (
              <button className="primary" onClick={() => refresh(true)}>
                Start local history
              </button>
            )}
            {!!count && (
              <button
                className="primary"
                disabled={loading || saving || !!error || !name.trim()}
                onClick={save}
              >
                {saving ? 'Saving…' : 'Save revision'}
              </button>
            )}
          </div>
        </>
      )}
    </Modal>
  )
}
