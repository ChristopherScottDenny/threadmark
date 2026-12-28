import { useState } from 'react'
import { FileIcon } from './FileIcon'

const actions = [
  ['person', 'Characters', 'Create character'],
  ['place', 'Places', 'Create place'],
  ['object', 'Items', 'Create item'],
] as const

export function SheetFields({ fromLink, initial, busy, linking, create }: {
  fromLink?: boolean
  initial: string
  busy: boolean
  linking: boolean
  create: (name: string, kind: 'person' | 'place' | 'object', aliases: string[]) => void
}) {
  const [name, setName] = useState(initial)
  const [aliases, setAliases] = useState('')
  const title = name.trim()
  const values = aliases.split('\n').map(value => value.trim()).filter(Boolean)
  return <>
    <label>Canonical name
      <input autoFocus={!fromLink || linking} readOnly={fromLink && !linking} disabled={busy}
        value={name} onChange={event => setName(event.target.value)} />
    </label>
    <label><span>Aliases <small>(one per line)</small></span>
      <textarea autoFocus={fromLink && !linking} placeholder="Optional" disabled={busy} rows={2}
        value={aliases} onChange={event => setAliases(event.target.value)} />
    </label>
    <div className="sheet-actions" role="group" aria-label="Create a Story Bible sheet">
      {actions.map(([kind, icon, label]) => (fromLink || kind !== 'object') &&
        <button key={kind} disabled={busy || !title} onClick={() => create(title, kind, values)}>
          <FileIcon kind={icon} />{label}
        </button>)}
    </div>
    <p className="sheet-note">Creating a sheet saves pending edits. {linking
      ? 'The link keeps your wording. Undo removes the link and keeps the sheet.'
      : fromLink ? 'The existing wikilink stays unchanged.' : 'The chapter text stays unchanged.'}</p>
  </>
}
