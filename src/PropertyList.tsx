import { parseItems } from './listItems'
import { useId, useState } from 'react'

const colors = ['Blue', 'Green', 'Gold', 'Rose', 'Purple', 'Teal']
const defaults = { characters: 'Blue', places: 'Green', tags: 'Purple' }

export function propertyColor(field: keyof typeof defaults, item: string) {
  return localStorage.getItem('threadmark.pill.' + JSON.stringify([field, item])) ?? defaults[field]
}

interface Props {
  field: keyof typeof defaults
  label: string
  items: string[]
  update: (items: string[]) => void
}

export function PropertyList({ field, label, items, update }: Props) {
  const id = useId()
  const [draft, setDraft] = useState('')
  const [choices, setChoices] = useState<Record<string, string>>({})
  // Keep the unfinished item in YAML too, so saving while typing never loses it.
  const committed = draft ? items.slice(0, -1) : items
  return <div className="property-list">
    <label htmlFor={id}>{label}</label>
    <div className="property-pills">
      {committed.map((item, index) => {
        const key = JSON.stringify([field, item])
        const color = choices[key] ?? propertyColor(field, item)
        return <span className="property-pill" data-color={color} key={index}>
          <span className="pill-color" title={`Change color for ${item}`}>
            {item}
            <select aria-label={`Color for ${item}`} value={color} onChange={event => {
              const next = event.target.value
              setChoices({ ...choices, [key]: next })
              localStorage.setItem('threadmark.pill.' + key, next)
            }}>
              {colors.map(name => <option key={name}>{name}</option>)}
            </select>
          </span>
          <button type="button" aria-label={`Remove ${item}`} onClick={() => {
            update(items.filter((_, i) => i !== index))
          }}>×</button>
        </span>
      })}
      <textarea id={id} rows={1} placeholder="Add with Enter or comma" value={draft}
        onBlur={() => setDraft('')}
        onKeyDown={event => {
          if (event.nativeEvent.isComposing) return
          if (event.key === 'Enter') {
            event.preventDefault()
            setDraft('')
          }
        }}
        onChange={event => {
          const next = parseItems(event.target.value)
          setDraft(next.draft)
          update([...committed, ...next.values])
        }} />
    </div>
  </div>
}
