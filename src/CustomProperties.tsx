import { useMemo, useState } from 'react'
import type { VaultFile } from './types/vault'
import { parseDocument, isMap, isScalar, isSeq, type Document } from 'yaml'

const reserved = new Set([
  'id',
  'position',
  'title',
  'status',
  'pov',
  'location',
  'characters',
  'places',
  'tags',
  'summary',
  'beats',
  'writing_goals',
  'type',
  'aliases',
  'first_appearance',
  'entities',
])
const kinds = ['Text', 'Select', 'Number', 'Boolean', 'Date', 'Wikilink', 'List'] as const
type Kind = (typeof kinds)[number]
type Entry = { key: string; kind: Kind; text: string }
const link = /^\[\[[^[\]\n]+\]\]$/

// Only expose values that can round-trip through these controls.
function entry(key: string, node: unknown): Entry | undefined {
  if (
    isSeq(node) &&
    !node.anchor &&
    node.items.every(
      (item) =>
        isScalar(item) &&
        !item.anchor &&
        typeof item.value === 'string' &&
        item.value &&
        !item.value.includes('\n'),
    )
  ) {
    return { key, kind: 'List', text: node.items.map((_, i) => node.get(i)).join('\n') }
  }
  if (!isScalar(node) || node.anchor) return
  const value = node.value
  if (typeof value === 'boolean') return { key, kind: 'Boolean', text: String(value) }
  if (typeof value === 'bigint' || (typeof value === 'number' && Number.isFinite(value)))
    return { key, kind: 'Number', text: String(value) }
  if (typeof value === 'string') return { key, kind: link.test(value) ? 'Wikilink' : 'Text', text: value }
  return undefined
}

function convert({ kind, text }: Entry) {
  if (!text.trim()) return
  if (kind === 'Boolean') return text === 'true'
  if (kind === 'Number') {
    if (/^[+-]?\d+$/.test(text)) return BigInt(text)
    if (!Number.isFinite(Number(text))) return
    return Number(text)
  }
  if (kind === 'List') return text.split('\n').filter(Boolean)
  if (kind === 'Wikilink') {
    const target = link.test(text) ? text : '[[' + text.trim() + ']]'
    return link.test(target) ? target : undefined
  }
  return text
}

interface Props {
  files: VaultFile[]
  doc: Document
  change: (path: string[], value?: unknown) => void
}

export function CustomProperties({ files, doc, change }: Props) {
  const [draft, setDraft] = useState<Entry>()
  const [editing, setEditing] = useState(false)
  const selecting = draft?.kind === 'Select'
  const choices = useMemo(() => {
    const values = new Map<string, Set<string>>()
    if (!selecting) return values
    for (const file of files) {
      if (!file.frontmatter) continue
      const { contents } = parseDocument(file.frontmatter)
      if (!isMap(contents)) continue
      for (const { key, value } of contents.items) {
        if (
          !isScalar(key) ||
          typeof key.value !== 'string' ||
          reserved.has(key.value) ||
          !isScalar(value) ||
          typeof value.value !== 'string' ||
          value.value.includes('\n')
        )
          continue
        const options = values.get(key.value) ?? new Set<string>()
        options.add(value.value)
        values.set(key.value, options)
      }
    }
    return values
  }, [files, selecting])
  if (!isMap(doc.contents)) return null
  const rows = doc.contents.items.flatMap(({ key, value }) => {
    if (!isScalar(key) || typeof key.value !== 'string' || reserved.has(key.value)) return []
    return [entry(key.value, value) ?? { key: key.value }]
  })
  const name = draft?.key.trim() ?? ''
  const duplicate = !editing && (reserved.has(name) || doc.has(name))
  const value = draft && convert(draft)
  return (
    <details className="custom-properties">
      <summary>Custom properties ({rows.length})</summary>
      {rows.map((row) => (
        <div className="custom-row" key={row.key}>
          <strong>{row.key}</strong>
          {'kind' in row ? (
            <>
              <button
                disabled={!!draft}
                aria-label={'Edit ' + row.key}
                onClick={() => {
                  setEditing(true)
                  setDraft(row)
                }}
              >
                Edit
              </button>
              <small>{row.text}</small>
            </>
          ) : (
            <small>Edit in Markdown</small>
          )}
        </div>
      ))}
      {draft ? (
        <>
          <label>
            Property name
            <input
              disabled={editing}
              value={draft.key}
              onChange={(e) => setDraft({ ...draft, key: e.target.value })}
            />
          </label>
          {duplicate && <small role="alert">This name is already in use or reserved.</small>}
          <label>
            Value type
            <select
              value={draft.kind}
              onChange={(e) =>
                setDraft({
                  ...draft,
                  kind: e.target.value as Kind,
                  text: e.target.value === 'Boolean' ? 'true' : e.target.value === 'Select' ? draft.text : '',
                })
              }
            >
              {kinds.map((kind) => (
                <option key={kind}>{kind}</option>
              ))}
            </select>
          </label>
          <label>
            Property value
            {draft.kind === 'Boolean' ? (
              <select value={draft.text} onChange={(e) => setDraft({ ...draft, text: e.target.value })}>
                <option>true</option>
                <option>false</option>
              </select>
            ) : draft.kind === 'List' || draft.kind === 'Text' ? (
              <textarea
                rows={3}
                placeholder={draft.kind === 'List' ? 'One per line' : undefined}
                value={draft.text}
                onChange={(e) => setDraft({ ...draft, text: e.target.value })}
              />
            ) : (
              <input
                list={selecting ? 'custom-values' : undefined}
                type={draft.kind === 'Date' ? 'date' : draft.kind === 'Number' ? 'number' : 'text'}
                value={draft.text}
                onChange={(e) => setDraft({ ...draft, text: e.target.value })}
              />
            )}
          </label>
          {selecting && (
            <datalist id="custom-values">
              {[...(choices.get(name) ?? [])].map((option) => (
                <option key={option} value={option} />
              ))}
            </datalist>
          )}
          <div className="custom-actions">
            <button
              disabled={!name || duplicate || value === undefined}
              onClick={() => {
                change([editing ? draft.key : name], value)
                setDraft(undefined)
              }}
            >
              Apply
            </button>
            <button onClick={() => setDraft(undefined)}>Cancel</button>
            {editing && (
              <button
                onClick={() => {
                  change([draft.key])
                  setDraft(undefined)
                }}
              >
                Remove
              </button>
            )}
          </div>
        </>
      ) : (
        <button
          onClick={() => {
            setEditing(false)
            setDraft({ key: '', kind: 'Text', text: '' })
          }}
        >
          + Add property
        </button>
      )}
    </details>
  )
}
