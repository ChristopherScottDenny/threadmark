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

function parseItems(text: string) {
  let start = 0
  const values = ['']
  for (let i = 0; i < text.length; i++) {
    if (text[i] === ',' || text[i] === '\n') { values.push(''); start = i + 1 }
    else {
      if (text[i] === '\\' && (text[i + 1] === ',' || text[i + 1] === '\\')) i++
      values[values.length - 1] += text[i]
    }
  }
  return { values: values.map(value => value.trim()).filter(Boolean), draft: text.slice(start).trimStart() }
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
