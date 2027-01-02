import { useEffect, useState } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import type { DbStatus } from './types/vault'

function relative(seconds: number | null) {
  if (seconds === null) return 'Not yet synced'
  const minutes = Math.floor((Date.now() / 1000 - seconds) / 60)
  if (minutes < 1) return 'Just now'
  if (minutes < 60) return minutes + ' min ago'
  if (minutes < 1440) return Math.floor(minutes / 60) + ' hr ago'
  return new Date(seconds * 1000).toLocaleDateString()
}

export function DatabaseStatus({ rebuild }: { rebuild: () => Promise<void> }) {
  const [status, set] = useState<DbStatus>({
    phase: 'indexing',
    bytes: 0,
    chapters: 0,
    entities: 0,
    synced: null,
    error: null,
  })
  const [pending, setPending] = useState(false)
  const [failure, setFailure] = useState('')
  useEffect(() => {
    let active = true
    let received = false
    const subscription = listen<DbStatus>('db-status-changed', (event) => {
      received = true
      if (active) {
        set(event.payload)
        setFailure('')
      }
    })
    void subscription
      .then(() => invoke<DbStatus>('get_db_status'))
      .then((initial) => {
        if (active && !received && initial) set(initial)
      })
      .catch((reason) => {
        if (active && !received) setFailure(String(reason))
      })
    return () => {
      active = false
      void subscription.then(
        (stop) => stop(),
        () => {},
      )
    }
  }, [])
  const phase = failure ? 'error' : status.phase
  const title =
    failure ||
    status.error ||
    (phase === 'ready' && status.synced
      ? 'Indexed ' + new Date(status.synced * 1000).toLocaleString()
      : 'Updating the local index')
  return (
    <>
      <button
        id="db-status"
        data-phase={phase}
        title={title}
        popoverTarget="db-info"
        onClick={() => set((previous) => ({ ...previous }))}
      >
        {phase === 'ready' ? 'DB Ready' : phase === 'error' ? 'DB Error' : 'Indexing…'}
      </button>
      <section id="db-info" popover="auto" aria-label="Database status">
        <strong>Local index</strong>
        <p>
          .threadmark/index.sqlite ·{' '}
          {(status.bytes / 1024).toLocaleString(undefined, { maximumFractionDigits: 1 })} KB
        </p>
        <dl>
          <dt>Chapters</dt>
          <dd>{status.chapters}</dd>
          <dt>Entities</dt>
          <dd>{status.entities}</dd>
          <dt>Last synced</dt>
          <dd>{relative(status.synced)}</dd>
        </dl>
        {phase === 'error' && <p role="alert">{title}</p>}
        <button
          disabled={pending || phase === 'indexing'}
          onClick={async () => {
            setPending(true)
            try {
              await rebuild()
            } catch (reason) {
              setFailure(String(reason))
            } finally {
              setPending(false)
            }
          }}
        >
          Rebuild Index
        </button>
      </section>
    </>
  )
}
