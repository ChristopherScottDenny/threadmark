import { lazy, Suspense, useEffect, useState } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { Modal } from './Modal'
import { FileIcon } from './FileIcon'
import type { SheetKind, SheetTemplate } from './types/vault'

const Markdown = lazy(() => import('react-markdown'))
const types = [
  ['person', 'Characters', 'Character', 'Ada Lovelace'],
  ['place', 'Places', 'Place', 'Blackwood Harbor'],
  ['object', 'Items', 'Item', 'Silver Compass'],
] as const

interface Props {
  initial?: SheetKind
  name?: string
  close: () => void
}

export function SheetTemplates({ initial = 'person', name, close }: Props) {
  const [kind, select] = useState<SheetKind>(initial)
  const [templates, setTemplates] = useState<Partial<Record<SheetKind, SheetTemplate>>>({})
  const [drafts, setDrafts] = useState<Partial<Record<SheetKind, string>>>({})
  const [preview, showPreview] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [discard, setDiscard] = useState(false)
  const template = templates[kind]
  const body = drafts[kind] ?? template?.custom_body ?? template?.default_body ?? ''
  const sample = name || types.find(([id]) => id === kind)![3]
  const changed = types.filter(
    ([id]) =>
      drafts[id] !== undefined && drafts[id] !== (templates[id]?.custom_body ?? templates[id]?.default_body),
  )

  useEffect(() => {
    if (template) return
    let active = true
    invoke<SheetTemplate>('sheet_template', { kind }).then(
      (value) => {
        if (active) setTemplates((previous) => ({ ...previous, [kind]: value }))
      },
      (reason) => {
        if (active) setError(String(reason))
      },
    )
    return () => {
      active = false
    }
  }, [kind, template])

  function edit(value: string) {
    setDrafts((previous) => ({ ...previous, [kind]: value }))
    setDiscard(false)
  }
  function cancel() {
    if (saving) return
    if (changed.length) setDiscard(!discard)
    else close()
  }
  async function save() {
    setError('')
    setSaving(true)
    let current = kind
    try {
      for (const [id] of changed) {
        current = id
        const saved = await invoke<SheetTemplate>('save_sheet_template', {
          kind: id,
          body: drafts[id],
          expected: templates[id]?.custom_body,
        })
        setTemplates((previous) => ({ ...previous, [id]: saved }))
      }
      close()
    } catch (reason) {
      select(current)
      setError(String(reason))
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal
      id="sheet-templates"
      aria-label="Story Bible templates"
      onCancel={(event) => {
        event.preventDefault()
        event.stopPropagation()
        cancel()
      }}
    >
      <h2>Story Bible templates</h2>
      <p>These templates apply only to new sheets in this vault.</p>
      <div className="template-types" role="group" aria-label="Sheet type">
        {types.map(([id, icon, label]) => (
          <button
            key={id}
            aria-pressed={kind === id}
            disabled={saving}
            onClick={() => {
              if (id !== kind) {
                setError('')
                setDiscard(false)
                select(id)
              }
            }}
          >
            <FileIcon kind={icon} />
            {label}
            {changed.some(([key]) => key === id) && <span aria-label="Unsaved">•</span>}
          </button>
        ))}
      </div>
      <div className="template-tools">
        <strong>{preview ? 'Preview' : 'Markdown body'}</strong>
        <button disabled={!template} onClick={() => showPreview(!preview)}>
          {preview ? 'Edit Markdown' : 'Preview'}
        </button>
      </div>
      {!template ? (
        !error && <p role="status">Loading template…</p>
      ) : preview ? (
        <article tabIndex={0} aria-label="Template preview">
          <Suspense fallback="Loading preview…">
            {body.trim() ? (
              <Markdown
                skipHtml
                components={{ img: ({ alt }) => <span>{alt}</span>, a: ({ children }) => <>{children}</> }}
              >
                {body.replaceAll('{{name}}', () => sample)}
              </Markdown>
            ) : (
              'New sheets will have an empty body.'
            )}
          </Suspense>
        </article>
      ) : (
        <textarea
          aria-label="Markdown body"
          value={body}
          disabled={saving}
          spellCheck={false}
          placeholder="Leave blank for an empty sheet"
          onChange={(event) => edit(event.target.value)}
        />
      )}
      <p>
        Use <code>{'{{name}}'}</code> for the canonical name. Threadmark adds the title, type and aliases to
        the YAML header.
      </p>
      {error && <p role="alert">{error}</p>}
      {discard && <p role="alert">Discard unsaved template changes?</p>}
      <div className="template-footer">
        <button
          disabled={saving || !template || template.default_body === body}
          onClick={() => template && edit(template.default_body)}
        >
          Restore default
        </button>
        {discard ? (
          <>
            <button onClick={() => setDiscard(false)}>Keep editing</button>
            <button onClick={close}>Discard</button>
          </>
        ) : (
          <>
            <button disabled={saving} onClick={cancel}>
              {changed.length ? 'Cancel' : 'Done'}
            </button>
            <button
              className="save-template"
              disabled={saving || !changed.length}
              onClick={() => void save()}
            >
              {saving ? 'Saving…' : 'Save templates'}
            </button>
          </>
        )}
      </div>
    </Modal>
  )
}
