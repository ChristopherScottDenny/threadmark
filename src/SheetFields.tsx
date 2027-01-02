import { useState } from 'react'
import { createPortal } from 'react-dom'
import { SheetTemplates } from './SheetTemplates'
import type { SheetKind } from './types/vault'
import { FileIcon } from './FileIcon'

const actions = [
  ['person', 'Characters', 'Create character'],
  ['place', 'Places', 'Create place'],
  ['object', 'Items', 'Create item'],
] as const

export function SheetFields({
  browser,
  field,
  fromLink,
  initial,
  busy,
  linking,
  create,
}: {
  browser?: SheetKind | 'all'
  field?: { only?: 'person' | 'place' }
  fromLink?: boolean
  initial: string
  busy: boolean
  linking: boolean
  create: (name: string, kind: SheetKind, aliases: string[]) => void
}) {
  const [editing, setEditing] = useState(false)
  const [name, setName] = useState(initial)
  const [aliases, setAliases] = useState('')
  const only = browser && browser !== 'all' ? browser : field?.only
  const fixedName = fromLink && !linking && !field
  const title = name.trim()
  const values = aliases
    .split('\n')
    .map((value) => value.trim())
    .filter(Boolean)
  return (
    <>
      <label>
        Canonical name
        <input
          autoFocus={!fixedName}
          readOnly={fixedName}
          disabled={busy}
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
      </label>
      <label>
        <span>
          Aliases <small>(one per line)</small>
        </span>
        <textarea
          autoFocus={fixedName}
          placeholder="Optional"
          disabled={busy}
          rows={2}
          value={aliases}
          onChange={(event) => setAliases(event.target.value)}
        />
      </label>
      <div className="sheet-actions" role="group" aria-label="Create a Story Bible sheet">
        {actions.map(
          ([kind, icon, label]) =>
            (only ? kind === only : browser || fromLink || kind !== 'object') && (
              <button key={kind} disabled={busy || !title} onClick={() => create(title, kind, values)}>
                <FileIcon kind={icon} />
                {label}
              </button>
            ),
        )}
      </div>
      <div className="template-shortcut">
        <button disabled={busy} onClick={() => setEditing(true)}>
          Edit templates…
        </button>
      </div>
      {editing &&
        createPortal(
          <SheetTemplates initial={only} name={title} close={() => setEditing(false)} />,
          document.body,
        )}
      <p className="sheet-note">
        Creating a sheet saves pending edits.{' '}
        {browser
          ? 'The new sheet opens for editing.'
          : field
            ? 'The link goes into the current field. Cancelling the form keeps the sheet.'
            : linking
              ? 'The link keeps your wording. Undo removes the link and keeps the sheet.'
              : fromLink
                ? 'The existing wikilink stays unchanged.'
                : 'The chapter text stays unchanged.'}
      </p>
    </>
  )
}
