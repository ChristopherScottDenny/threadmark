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
  locked?: Set<string>
  items: string[]
  update: (items: string[]) => void
}

export function PropertyList({ field, label, items, locked, update }: Props) {
  const id = useId()
  const [draft, setDraft] = useState('')
  const [choices, setChoices] = useState<Record<string, string>>({})
  // Keep the unfinished item in YAML too, so saving while typing never loses it.
  const committed = draft ? items.slice(0, -1) : items
  return (
    <div className="property-list" data-field={field}>
      <label htmlFor={id}>{label}</label>
      <div className="property-pills">
        {committed.map((item, index) => {
          const key = JSON.stringify([field, item])
          const color = choices[key] ?? propertyColor(field, item)
          return (
            <span className="property-pill" data-color={color} key={index}>
              <span className="pill-color" title={`Change color for ${item}`}>
                {item}
                <select
                  aria-label={`Color for ${item}`}
                  value={color}
                  onChange={(event) => {
                    const next = event.target.value
                    setChoices({ ...choices, [key]: next })
                    localStorage.setItem('threadmark.pill.' + key, next)
                  }}
                >
                  {colors.map((name) => (
                    <option key={name}>{name}</option>
                  ))}
                </select>
              </span>
              {locked?.has(item) ? (
                <span
                  role="img"
                  aria-label={`Linked to ${item}`}
                  title="Remove the chapter links to unlock this entry"
                >
                  <svg
                    width="12"
                    height="12"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.6"
                    viewBox="0 0 16 16"
                    aria-hidden="true"
                  >
                    <rect x="3" y="7" width="10" height="8" rx="2" />
                    <path d="M5 7V4a3 3 0 0 1 6 0v3" />
                  </svg>
                </span>
              ) : (
                <button
                  type="button"
                  aria-label={`Remove ${item}`}
                  onClick={() => {
                    update(items.filter((_, i) => i !== index))
                  }}
                >
                  ×
                </button>
              )}
            </span>
          )
        })}
        <textarea
          id={id}
          rows={1}
          placeholder="Add with Enter or comma"
          value={draft}
          onBlur={() => setDraft('')}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing) return
            if (event.key === 'Enter') {
              event.preventDefault()
              setDraft('')
            }
          }}
          onChange={(event) => {
            const next = parseItems(event.target.value)
            setDraft(next.draft)
            update([...committed, ...next.values])
          }}
        />
      </div>
    </div>
  )
}
