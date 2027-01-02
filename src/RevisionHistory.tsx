import { useContextActions } from './ContextActions'
import { invoke } from '@tauri-apps/api/core'
import { useEffect, useState } from 'react'
import { Modal } from './Modal'
import type { RevisionFile, TimelineEntry, VaultSnapshot } from './types/vault'

export function useRevisionStatus(vault: VaultSnapshot | null, signal: number, saving: boolean) {
  const [focus, refresh] = useState(0)
  useEffect(() => {
    const update = () => refresh((value) => value + 1)
    window.addEventListener('focus', update)
    return () => window.removeEventListener('focus', update)
  }, [])
  const [status, setStatus] = useState<{ files?: RevisionFile[]; error?: string }>({})
  useEffect(() => {
    setStatus({})
  }, [vault?.name])
  useEffect(() => {
    if (!vault || saving) return
    let active = true
    const timer = setTimeout(() => {
      void invoke<RevisionFile[] | null>('revision_status')
        .then((files) => {
          if (active) setStatus({ files: files ?? undefined })
        })
        .catch((reason) => {
          if (active) setStatus({ error: String(reason) })
        })
    }, 250)
    return () => {
      active = false
      clearTimeout(timer)
    }
  }, [vault, signal, saving, focus])
  return status
}

interface Props {
  path?: string
  review: (id: string) => void
  save: () => void
  status: ReturnType<typeof useRevisionStatus>
  saving: boolean
}

export function RevisionHistory({ path, review, save, status, saving }: Props) {
  const [whole, setWhole] = useState(!path)
  const [tagged, setTagged] = useState(false)
  const scope = whole ? undefined : path
  const count = status.files?.length
  return (
    <section className="file-history" aria-label="Git history">
      <div className="history-scope">
        <button disabled={!path} aria-pressed={!!scope} onClick={() => setWhole(false)}>
          This file
        </button>
        <button aria-pressed={!scope} onClick={() => setWhole(true)}>
          Whole vault
        </button>
      </div>
      {scope ? (
        <strong>{scope.split('/').pop()}</strong>
      ) : (
        <>
          {status.error && <p role="alert">{status.error}</p>}
          {count !== undefined && (
            <p>
              {count} {count === 1 ? 'change' : 'changes'} since last revision
            </p>
          )}
        </>
      )}
      <button onClick={save}>{!scope && count ? 'Review changes and save revision' : 'Save Revision'}</button>
      <label>
        <input type="checkbox" checked={tagged} onChange={(e) => setTagged(e.target.checked)} /> Milestones
        only
      </label>
      {!saving && (
        <Timeline key={JSON.stringify([scope, tagged])} path={scope} tagged={tagged} review={review} />
      )}
    </section>
  )
}

function Timeline({ path, tagged, review }: Pick<Props, 'path' | 'review'> & { tagged: boolean }) {
  const [rows, setRows] = useState<TimelineEntry[]>([])
  const [after, setAfter] = useState<string | null>(null)
  const [more, setMore] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [selected, select] = useState('')
  const [mark, setMark] = useState<TimelineEntry>()
  const [preview, setPreview] = useState<{ entry: TimelineEntry; file: RevisionFile }>()
  useEffect(() => {
    let active = true
    setLoading(true)
    void invoke<TimelineEntry[]>('revision_timeline', { path: path ?? null, tagged, after })
      .then((page) => {
        if (!active) return
        setRows((previous) => (after ? previous.concat(page) : page))
        setMore(page.length === 30)
      })
      .catch((reason) => {
        if (active) setError(String(reason))
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [after, path, tagged])

  const context = useContextActions()
  return (
    <>
      {context.dialog}
      {rows.map((entry, index) => {
        const date = new Date(entry.time * 1000)
        const expanded = entry.id === selected
        return (
          <div key={entry.id}>
            {(!index || date.toDateString() !== new Date(rows[index - 1].time * 1000).toDateString()) && (
              <strong>{date.toLocaleDateString(undefined, { dateStyle: 'medium' })}</strong>
            )}
            <div className="timeline-row" data-tagged={!!entry.tags.length}>
              <button
                {...context.bind(entry.summary || entry.id.slice(0, 7), [
                  {
                    text: expanded ? 'Hide revision details' : 'Show revision details',
                    action: () => select(expanded ? '' : entry.id),
                  },
                  { text: 'Mark as milestone', action: () => setMark(entry) },
                ])}
                aria-expanded={expanded}
                onClick={() => (path ? review(entry.id) : select(expanded ? '' : entry.id))}
              >
                {entry.summary || entry.id.slice(0, 7)}
                <small>
                  {date.toLocaleTimeString(undefined, { timeStyle: 'short' })} · {entry.files.length}{' '}
                  {entry.files.length === 1 ? 'file' : 'files'}
                </small>
                {entry.tags.map((tag, i) => (
                  <span className="milestone" key={i}>
                    <svg
                      aria-hidden="true"
                      width="12"
                      height="12"
                      viewBox="0 0 20 20"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.6"
                    >
                      <path d="M2 2h8l8 8-8 8-8-8Z" />
                      <circle cx="6" cy="6" r="1.3" />
                    </svg>{' '}
                    {tag}
                  </span>
                ))}
              </button>
              {expanded && (
                <div className="revision-details">
                  <RevisionId id={entry.id} />
                  {entry.note && <p>{entry.note}</p>}
                  <button onClick={() => setMark(entry)}>Mark as milestone</button>
                  {!path &&
                    (entry.files.length ? (
                      entry.files.map((file) => (
                        <button key={file.path} onClick={() => setPreview({ entry, file })}>
                          {file.change} · {file.path}
                        </button>
                      ))
                    ) : (
                      <p>No manuscript changes.</p>
                    ))}
                </div>
              )}
            </div>
          </div>
        )
      })}
      {loading ? (
        <p role="status">Loading history…</p>
      ) : error ? (
        <p role="alert">{error}</p>
      ) : !rows.length ? (
        <p>
          {tagged ? 'No milestones here. Clear Milestones only to see all revisions.' : 'No revisions yet.'}
        </p>
      ) : (
        more && <button onClick={() => setAfter(rows[rows.length - 1].id)}>Load older revisions</button>
      )}
      {mark && (
        <Mark
          entry={mark}
          close={() => setMark(undefined)}
          saved={(name) => {
            setRows((items) =>
              items.map((item) => (item.id === mark.id ? { ...item, tags: [...item.tags, name] } : item)),
            )
            setMark(undefined)
          }}
        />
      )}
      {preview && <Patch {...preview} close={() => setPreview(undefined)} />}
    </>
  )
}

function RevisionId({ id }: { id: string }) {
  const [label, setLabel] = useState('Copy revision ID')
  return (
    <button
      title={id}
      onClick={() => {
        void navigator.clipboard.writeText(id).then(
          () => setLabel('Copied'),
          () => setLabel(id),
        )
      }}
    >
      <code>{id.slice(0, 7)}</code> {label}
    </button>
  )
}

function Mark({
  entry,
  close,
  saved,
}: {
  entry: TimelineEntry
  close: () => void
  saved: (name: string) => void
}) {
  const [name, setName] = useState('')
  const [error, setError] = useState('')
  const [pending, setPending] = useState(false)
  return (
    <Modal
      id="revision-dialog"
      aria-label="Mark as milestone"
      onCancel={(e) => (pending ? e.preventDefault() : close())}
    >
      <h2>Mark as milestone</h2>
      <p>
        {entry.summary} · {entry.id.slice(0, 7)}
      </p>
      <label>
        Milestone name
        <input autoFocus value={name} onChange={(e) => setName(e.target.value)} />
      </label>
      {error && <p role="alert">{error}</p>}
      <button disabled={pending} onClick={close}>
        Cancel
      </button>
      <button
        disabled={pending || !name.trim()}
        onClick={() => {
          setPending(true)
          void invoke('mark_milestone', { revision: entry.id, name: name.trim() })
            .then(() => saved(name.trim()))
            .catch((reason) => {
              setPending(false)
              setError(String(reason))
            })
        }}
      >
        Create milestone
      </button>
    </Modal>
  )
}

function Patch({ entry, file, close }: { entry: TimelineEntry; file: RevisionFile; close: () => void }) {
  const [patch, setPatch] = useState<string>()
  const [error, setError] = useState('')
  useEffect(() => {
    void invoke<string>('revision_patch', { revision: entry.id, path: file.path })
      .then(setPatch)
      .catch((reason) => setError(String(reason)))
  }, [entry, file])
  return (
    <Modal className="revision-patch" aria-label="Revision comparison" onCancel={close}>
      <button onClick={close}>Done</button>
      <h2>{entry.summary}</h2>
      <p>
        {file.change} · {file.path}
      </p>
      {error ? (
        <p role="alert">{error}</p>
      ) : patch === undefined ? (
        'Loading comparison…'
      ) : (
        <pre>
          {patch
            .replace(/^diff --git [\s\S]*?(?=^@@ )/m, '')
            .split('\n')
            .map((line, i) => (
              <span key={i} data-prefix={line[0]}>
                {line + '\n'}
              </span>
            ))}
        </pre>
      )}
    </Modal>
  )
}
