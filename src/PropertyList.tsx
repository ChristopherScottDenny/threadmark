import { useState } from 'react'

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

function parseItems(text: string) {
  const values = ['']
  for (let i = 0; i < text.length; i++) {
    if (text[i] === ',' || text[i] === '\n') values.push('')
    else {
      if (text[i] === '\\' && (text[i + 1] === ',' || text[i + 1] === '\\')) i++
      values[values.length - 1] += text[i]
    }
  }
  return values.map(value => value.trim()).filter(Boolean)
}

export function PropertyList({ field, label, items, update }: Props) {
  // Keep separators and spaces intact while typing, including across autosaves.
  const [editing, setEditing] = useState<string>()
  const [choices, setChoices] = useState<Record<string, string>>({})
  const formatted = items.map(item => item.replace(/[\\,]/g, '\\$&')).join(', ')
  return <div className="property-list">
    <label>{label}
      <textarea rows={2} placeholder="Separate with commas" value={editing ?? formatted}
        onBlur={() => setEditing(undefined)}
        onChange={event => {
          const text = event.target.value
          setEditing(text)
          update(parseItems(text))
        }} />
    </label>
    <div className="property-pills">
      {items.map((item, index) => {
        const key = JSON.stringify([field, item])
        const color = choices[key] ?? propertyColor(field, item)
        return <span className="property-pill" data-color={color} key={index} title={`Change color for ${item}`}>
          {item}
          <select aria-label={`Color for ${item}`} value={color} onChange={event => {
            const next = event.target.value
            setChoices({ ...choices, [key]: next })
            localStorage.setItem('threadmark.pill.' + key, next)
          }}>
            {colors.map(name => <option key={name}>{name}</option>)}
          </select>
        </span>
      })}
    </div>
  </div>
}
