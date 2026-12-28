import { useState } from 'react'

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
    <p>Creating a sheet saves pending edits. {linking
      ? 'The link keeps your wording. Undo removes the link and keeps the sheet.'
      : fromLink ? 'The existing wikilink stays unchanged.' : 'The chapter text stays unchanged.'}</p>
    <label>Canonical name
      <input readOnly={fromLink && !linking} disabled={busy} value={name} onChange={event => setName(event.target.value)} />
    </label>
    <label>Aliases (one per line)
      <textarea disabled={busy} rows={3} value={aliases} onChange={event => setAliases(event.target.value)} />
    </label>
    <button disabled={busy || !title} onClick={() => create(title, 'person', values)}>Create character</button>
    <button disabled={busy || !title} onClick={() => create(title, 'place', values)}>Create place</button>
    {fromLink && <button disabled={busy || !title} onClick={() => create(title, 'object', values)}>Create item</button>}
  </>
}
