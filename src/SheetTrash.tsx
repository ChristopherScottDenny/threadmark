import { useEffect, useState } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { Modal } from './Modal'
import type { SheetReferences, TrashedSheet } from './types/vault'

interface Props {
  busy: boolean
  error: string
  close: () => void
}

export function DeleteSheet({
  name,
  counts,
  busy,
  error,
  close,
  remove,
}: Props & {
  name: string
  counts?: SheetReferences
  remove: () => void
}) {
  return (
    <Modal
      className="sheet-trash"
      aria-label="Delete Story Bible entry"
      onCancel={(event) => {
        event.preventDefault()
        if (!busy) close()
      }}
    >
      <div className="sheet-kicker">Story Bible</div>
      <h2>Move “{name}” to Trash?</h2>
      {counts ? (
        <>
          <h3>
            References in {counts.chapters} {counts.chapters === 1 ? 'chapter' : 'chapters'}
          </h3>
          <dl>
            <dt>Links in prose</dt>
            <dd>{counts.prose}</dd>
            <dt>Chapter properties</dt>
            <dd>{counts.properties}</dd>
            <dt>Story beats</dt>
            <dd>{counts.beats}</dd>
            <dt>Scene breaks</dt>
            <dd>{counts.scenes}</dd>
            <dt>Links from other sheets</dt>
            <dd>{counts.sheets}</dd>
          </dl>
          <p>
            Counts include links using aliases. Your manuscript and links stay unchanged. You can restore the
            sheet from Trash in this vault.
          </p>
        </>
      ) : (
        !error && <p role="status">Checking references…</p>
      )}
      {error && <p role="alert">{error}</p>}
      <div className="sheet-footer">
        <button disabled={busy} onClick={close}>
          Cancel
        </button>
        <button className="danger" disabled={busy || !counts} onClick={remove}>
          Move to Trash
        </button>
      </div>
    </Modal>
  )
}

export function SheetTrash({ busy, error, close, restore }: Props & { restore: (id: string) => void }) {
  const [items, setItems] = useState<TrashedSheet[]>()
  const [purging, setPurging] = useState<TrashedSheet>()
  const [working, setWorking] = useState(false)
  const [failure, setFailure] = useState('')
  useEffect(() => {
    invoke<TrashedSheet[]>('list_sheet_trash').then(setItems, (reason) => setFailure(String(reason)))
  }, [])
  async function purge(item: TrashedSheet) {
    setWorking(true)
    try {
      await invoke('purge_sheet', { id: item.id })
      setItems((items) => items?.filter((entry) => entry.id !== item.id))
      setPurging(undefined)
      setFailure('')
    } catch (reason) {
      setFailure(String(reason))
    } finally {
      setWorking(false)
    }
  }
  const disabled = working || busy
  const details = (item: TrashedSheet) => (
    <small>
      {item.path} · {new Date(item.deleted_at * 1000).toLocaleString()}
    </small>
  )
  function cancel() {
    if (disabled) return
    if (purging) {
      setPurging(undefined)
      setFailure('')
    } else close()
  }
  return (
    <Modal
      className="sheet-trash"
      aria-label="Story Bible Trash"
      onCancel={(event) => {
        event.preventDefault()
        cancel()
      }}
    >
      <div className="sheet-kicker">Story Bible</div>
      <h2>{purging ? 'Permanently delete “' + purging.name + '”?' : 'Trash'}</h2>
      {(failure || error) && <p role="alert">{failure || error}</p>}
      {purging ? (
        <>
          {details(purging)}
          <p>
            This permanently removes the Markdown file from this vault’s Trash. You can’t undo this action.
          </p>
          <div className="sheet-footer">
            <button autoFocus disabled={disabled} onClick={cancel}>
              Cancel
            </button>
            <button className="danger" disabled={disabled} onClick={() => void purge(purging)}>
              Delete permanently
            </button>
          </div>
        </>
      ) : (
        <>
          {!items && !failure && <p role="status">Loading sheets…</p>}
          {items?.length === 0 && <p>Trash is empty.</p>}
          {items?.map((item) => (
            <div className="trashed-entry" key={item.id}>
              <div>
                <strong>{item.name}</strong>
                {details(item)}
              </div>
              <button disabled={disabled} onClick={() => restore(item.id)}>
                Restore
              </button>
              <button disabled={disabled} className="danger" onClick={() => setPurging(item)}>
                Delete…
              </button>
            </div>
          ))}
          <div className="sheet-footer">
            <button disabled={disabled} onClick={close}>
              Done
            </button>
          </div>
        </>
      )}
    </Modal>
  )
}
