import { useLayoutEffect, useRef, useState, type RefObject } from 'react'

interface Props {
  input: RefObject<HTMLInputElement | null>
  index: Map<string, Set<string>>
  query: string
  change: (value: string) => void
}

// Skip quoted prose, including unfinished phrases, when identifying property keys.
function fields(query: string) {
  return [...query.matchAll(/"(?:\\.|[^"\\])*(?:"|$)|“(?:\\.|[^”\\])*(?:”|$)|(?:^|(?<=[\s(]))([\p{L}\p{N}_.-]+):/gu)]
    .filter(match => match[1])
}

function quote(value: string) {
  return !value || /[\s()"“”~]|^(AND|OR|NOT)$/.test(value) ? JSON.stringify(value) : value
}

export function SearchInput({ input, index, query, change }: Props) {
  const mirror = useRef<HTMLDivElement>(null)
  const active = useRef<HTMLLIElement>(null)
  const [open, setOpen] = useState(false)
  const [selected, setSelected] = useState(-1)
  const keys = fields(query)
  const last = keys.at(-1)
  const tail = last && query.slice(last.index + last[0].length)
  const field = last && tail !== undefined && /^\s*[^\s()"“”]*$/.test(tail) ? last[1] : undefined
  const token = query.match(/(?:^|[\s(])([\p{L}\p{N}_.-]+)$/u)?.[1]
  const prefix = field ? tail!.trimStart() : token
  const choices = !open || prefix === undefined ? [] : (field
    ? [...index.get(field) ?? []].sort((a, b) => a.localeCompare(b))
    : [...index.keys()].map(key => key + ':').concat(['AND ', 'OR ', 'NOT ']))
    .filter(value => value.toLowerCase().startsWith(prefix.toLowerCase()))
  const expanded = choices.length > 0
  const current = selected < choices.length ? selected : -1
  function complete(value: string) {
    change(query.slice(0, query.length - prefix!.length) + (field ? quote(value) : value))
    setOpen(!field && value.endsWith(':'))
    setSelected(-1)
    input.current?.focus()
  }

  useLayoutEffect(() => {
    active.current?.scrollIntoView({ block: 'nearest' })
  }, [current])
  function syncScroll() {
    if (mirror.current && input.current) mirror.current.scrollLeft = input.current.scrollLeft
  }
  useLayoutEffect(syncScroll, [query])

  return <div className="query-box">
    <div className="query-field">
      <div className="query-mirror" ref={mirror} aria-hidden="true">
        {keys.map(({ index, 0: key }, i) => <span key={index}>
          {query.slice(i ? keys[i - 1].index + keys[i - 1][0].length : 0, index)}<b>{key}</b>
        </span>)}
        {query.slice(last ? last.index + last[0].length : 0)}
      </div>
      <input ref={input} type="search" role="combobox" autoCapitalize="off" autoCorrect="off" autoComplete="off"
        aria-label="Search vault" placeholder="Search vault…" aria-autocomplete="list" aria-expanded={expanded}
        aria-controls={expanded ? 'query-options' : undefined}
        aria-activedescendant={current >= 0 ? 'suggestion-' + current : undefined}
        value={query} onScroll={syncScroll} onBlur={() => setOpen(false)}
        onClick={e => { setOpen(e.currentTarget.selectionStart === query.length); setSelected(-1) }}
        onChange={e => {
          change(e.target.value)
          setOpen(e.target.selectionStart === e.target.value.length)
          setSelected(-1)
        }}
        onKeyDown={e => {
          if (!expanded || e.nativeEvent.isComposing) return
          if (e.key === 'ArrowDown') setSelected((current + 1) % choices.length)
          else if (e.key === 'ArrowUp') setSelected(current <= 0 ? choices.length - 1 : current - 1)
          else if (e.key === 'Escape') setOpen(false)
          else if (e.key === 'Enter' && (current >= 0 || (field && !prefix))) complete(choices[Math.max(current, 0)])
          else {
            if (['ArrowLeft', 'Home', 'Enter'].includes(e.key)) setOpen(false)
            return
          }
          e.stopPropagation()
          e.preventDefault()
        }} />
    </div>
    {expanded && <ul id="query-options" role="listbox" aria-label={field ? field + ' values' : 'Search filters'}>
      {choices.map((value, i) => <li key={value} id={'suggestion-' + i} ref={current === i ? active : null}
        role="option" aria-selected={current === i} onMouseDown={e => e.preventDefault()}
        onClick={() => complete(value)}>{value || '""'}</li>)}
    </ul>}
  </div>
}
