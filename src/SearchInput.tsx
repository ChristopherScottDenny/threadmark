import { useImperativeHandle, useLayoutEffect, useRef, useState, type RefObject } from 'react'

export interface QueryEditor {
  select: (start?: number, end?: number) => void
}

interface Props {
  input: RefObject<HTMLInputElement | null>
  editor: RefObject<QueryEditor | null>
  index: Map<string, Set<string>>
  query: string
  change: (value: string) => void
}

function quote(value: string) {
  return !value || /[\s()"“”~]|^(AND|OR|NOT)$/.test(value) ? JSON.stringify(value) : value
}

function label(value: string) {
  return /^["“]/.test(value) ? value.slice(1, -1).replace(/\\(.)/gu, '$1') : value
}

// Consume quoted phrases as units so property-like prose stays literal.
function tokens(query: string) {
  const pattern =
    /(?<![^\s(])([\p{L}\p{N}_.-]+):\s*((?!AND\b|OR\b|NOT\b)(?:"(?:\\.|[^"\\])*"|“(?:\\.|[^”\\])*”|[^\s()~"“”]+))(?=$|[\s)])|"(?:\\.|[^"\\])*(?:"|$)|“(?:\\.|[^”\\])*(?:”|$)|(?<![^\s(])(AND|OR|NOT)(?=$|[\s(])|[^\s()"“]+|[()]/gu
  return Array.from(query.matchAll(pattern), (match) => {
    const [raw, key, value, operator] = match
    return { raw, key, value, operator, start: match.index, end: match.index + raw.length }
  })
}

function Icon({ field }: { field?: string }) {
  const path = !field
    ? 'M11 11l4 4 M12 7a5 5 0 1 1-10 0 5 5 0 1 1 10 0'
    : /^tags?$/.test(field)
      ? 'M6 2L4 14 M12 2l-2 12 M2 6h12 M1 10h12'
      : /^characters?$/.test(field)
        ? 'M11 5a3 3 0 1 1-6 0 3 3 0 1 1 6 0 M2 14a6 5 0 0 1 12 0'
        : /^places?$/.test(field)
          ? 'M8 15S3 10 3 6a5 5 0 0 1 10 0c0 4-5 9-5 9z M10 6a2 2 0 1 1-4 0 2 2 0 1 1 4 0'
          : 'M8 1l7 7-7 7-7-7z'
  return (
    <svg
      aria-hidden="true"
      width="14"
      height="14"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinejoin="round"
      strokeLinecap="round"
    >
      <path d={path} />
    </svg>
  )
}

export function SearchInput({ input, editor, index, query, change }: Props) {
  const active = useRef<HTMLLIElement>(null)
  const [caret, setCaret] = useState<number | null>(null)
  const [raw, setRaw] = useState(false)
  const [paused, setPaused] = useState(false)
  const [armed, setArmed] = useState(false)
  const [selected, setSelected] = useState(-1)
  const restore = useRef<[number, number] | null>(null)
  const items = tokens(query)
  // The native input owns the unfinished suffix. Keep the source string intact.
  const boundary = raw
    ? 0
    : items.reduce((end, item, i) => {
        if (caret !== null && item.end >= caret) return end
        if (item.operator && items[i - 1]?.raw.endsWith(':')) return end
        return item.key || item.operator ? item.end : end
      }, 0)
  const prefix = items.filter((item) => item.end <= boundary)
  const last = prefix.at(-1)
  const before = query.slice(0, caret ?? query.length)
  const after = query.slice(before.length)
  const unquoted = before.replace(/"(?:\\.|[^"\\])*"|“(?:\\.|[^”\\])*”/gu, ' ')
  const partial = unquoted.match(/(?:^|[\s(])([\p{L}\p{N}_.-]+):\s*([^\s()"“”]*)$/u)
  const field = partial?.[1]
  const term = partial?.[2] ?? before.match(/(?:^|[\s(])([\p{L}\p{N}_.-]+)$/u)?.[1]
  const suggest =
    !paused && caret !== null && !/["“]/.test(unquoted) && /^(?:$|[\s)])/.test(after) && term !== undefined
  const matches = !suggest
    ? []
    : (field
        ? [...(index.get(field) ?? [])].sort((a, b) => a.localeCompare(b))
        : [...index.keys()].map((key) => key + ':').concat(['AND ', 'OR ', 'NOT '])
      ).filter((value) => value.toLowerCase().startsWith(term.toLowerCase()))
  const literal = !field && matches.length ? JSON.stringify(term) : undefined
  const choices = literal ? [...matches, literal] : matches
  const expanded = choices.length > 0
  const current = selected < choices.length ? selected : -1

  function dismiss() {
    setSelected(-1)
    setCaret(null)
    setPaused(false)
    setArmed(false)
    setRaw(false)
  }
  function edit(start = 0, end = query.length) {
    dismiss()
    setRaw(true)
    input.current?.focus()
    if (raw) input.current?.setSelectionRange(start, end)
    else restore.current = [start, end]
  }
  useImperativeHandle(editor, () => ({ select: edit }))
  useLayoutEffect(() => {
    if (restore.current) {
      input.current?.setSelectionRange(...restore.current)
      restore.current = null
    }
  })
  useLayoutEffect(() => {
    active.current?.scrollIntoView({ block: 'nearest' })
  }, [current])

  function complete(value: string) {
    const replacement = before.slice(0, before.length - term!.length) + (field ? quote(value) : value)
    dismiss()
    change(replacement + after)
    if (!field && value.endsWith(':')) setCaret(replacement.length)
    if (after) {
      setRaw(true)
      restore.current = [replacement.length, replacement.length]
    }
    input.current?.focus()
  }

  function remove(item: (typeof items)[number]) {
    let left = query.slice(0, item.start).trimEnd()
    let right = query.slice(item.end).trimStart()
    left = left.replace(/(?:^|\s)NOT$/, '').trimEnd()
    if (/^(AND|OR)\s/.test(right)) right = right.replace(/^(AND|OR)\s+/, '')
    else left = left.replace(/(?:^|\s)(AND|OR|NOT)$/, '').trimEnd()
    change([left, right].filter(Boolean).join(' '))
    dismiss()
    input.current?.focus()
  }

  return (
    <div className="query-box">
      <div
        className="query-field"
        onClick={(e) => {
          if (e.target === e.currentTarget) input.current?.focus()
        }}
      >
        <Icon />
        {prefix.map((item) =>
          item.key ? (
            <span key={item.start} className="query-chip" data-selected={armed && item === last}>
              <button
                type="button"
                aria-label={'Edit ' + item.raw}
                title={item.raw}
                onClick={() => edit(item.end - item.value.length, item.end)}
              >
                <Icon field={item.key} />
                <b>{item.key}:</b>
                <span>{label(item.value) || '""'}</span>
              </button>
              <button type="button" aria-label={'Remove ' + item.raw} onClick={() => remove(item)}>
                ×
              </button>
            </span>
          ) : (
            <button
              key={item.start}
              type="button"
              className={item.operator ? 'query-op' : 'query-text'}
              onClick={() => edit(item.start, item.end)}
            >
              {item.raw}
            </button>
          ),
        )}
        <input
          ref={input}
          type="search"
          role="combobox"
          autoCapitalize="off"
          autoCorrect="off"
          autoComplete="off"
          aria-label="Search vault"
          placeholder={boundary ? '' : 'Search vault…'}
          aria-autocomplete="list"
          aria-expanded={expanded}
          aria-controls={expanded ? 'query-options' : undefined}
          aria-activedescendant={current >= 0 ? 'suggestion-' + current : undefined}
          className={field && suggest ? 'query-pending' : undefined}
          value={query.slice(boundary)}
          onBlur={dismiss}
          onClick={(e) => {
            setCaret(e.currentTarget.value ? boundary + (e.currentTarget.selectionStart ?? 0) : null)
            setPaused(false)
            setSelected(-1)
            setArmed(false)
          }}
          onChange={(e) => {
            setPaused(false)
            const value = e.target.value
            const space = boundary && value && !/^[\s()]/.test(value) ? ' ' : ''
            if (raw && e.target.selectionStart === value.length) setRaw(false)
            change(query.slice(0, boundary) + space + value)
            const position = e.target.selectionStart ?? value.length
            if (position < value.length && !boundary) setRaw(true)
            setCaret(boundary + space.length + position)
            setSelected(-1)
            setArmed(false)
          }}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return
            const el = e.currentTarget
            if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') {
              e.preventDefault()
              edit()
              return
            }
            if (last && e.key === 'ArrowLeft' && !el.selectionEnd && !e.shiftKey) {
              e.preventDefault()
              edit(boundary, boundary)
              return
            }
            if (last && e.key === 'Backspace' && !el.selectionEnd && !el.selectionStart) {
              e.preventDefault()
              if (!last.key) edit(last.start, last.end)
              else if (armed) remove(last)
              else setArmed(true)
              return
            }
            setArmed(false)
            if (expanded && e.key === 'ArrowDown') setSelected((current + 1) % choices.length)
            else if (expanded && e.key === 'ArrowUp')
              setSelected(current <= 0 ? choices.length - 1 : current - 1)
            else if (expanded && e.key === 'Escape') dismiss()
            else if (
              expanded &&
              ((e.key === 'Tab' && !e.shiftKey) || (e.key === 'Enter' && (current >= 0 || (field && !term))))
            ) {
              complete(choices[Math.max(current, 0)])
            } else {
              if (e.key === 'Enter') dismiss()
              if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) setPaused(true)
              return
            }
            e.stopPropagation()
            e.preventDefault()
          }}
        />
      </div>
      {expanded && (
        <ul id="query-options" role="listbox" aria-label={field ? field + ' values' : 'Search filters'}>
          <li role="presentation" className="query-caption">
            {field ? field + ' values' : 'Properties & operators'}
          </li>
          {choices.map((value, i) => (
            <li
              key={value}
              id={'suggestion-' + i}
              ref={current === i ? active : null}
              role="option"
              aria-selected={current === i}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => complete(value)}
            >
              {value === literal ? (
                <>
                  <Icon />
                  Search for “{term}”
                </>
              ) : (
                <>
                  {(field || value.endsWith(':')) && <Icon field={field ?? value.slice(0, -1)} />}
                  {value || '""'}
                  {!field && <small>{value.endsWith(':') ? 'Property' : 'Operator'}</small>}
                </>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
