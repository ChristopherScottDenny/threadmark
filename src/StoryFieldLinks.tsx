import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { expandAliases, linkCatalog, linkText, suggestLinks } from './linkSuggestions'
import type { EditorEntity, VaultFile } from './types/vault'

type Field = HTMLInputElement | HTMLTextAreaElement
type Restriction = 'person' | 'place'
export type FieldTarget = {
  field: Field
  only?: Restriction
  name: string
  mention: boolean
  insert: (name: string, alias?: string) => void
}

function trigger(field: Field) {
  const caret = field.selectionStart
  if (caret === null || field.selectionEnd !== caret) return
  const before = field.value.slice(0, caret)
  const match = /(?:\[\[|(?<![\p{L}\p{N}_.])@)([^[\]@|#\n]*)$/u.exec(before)
  if (!match) return
  const query = match[1].trim()
  const value = field.value
  const end = caret + (match[0].startsWith('[[') && value.startsWith(']]', caret) ? 2 : 0)
  const kind = field.dataset.storyLinks
  const only: Restriction | undefined = kind === 'person' || kind === 'place' ? kind : undefined
  return {
    field,
    only,
    name: query,
    mention: match[0].startsWith('@'),
    insert(name: string, alias?: string) {
      if (!field.isConnected || field.value !== value) return
      const text = linkText(name, alias)
      const target = field.name === 'characters' ? text.replace(/([\\,])/g, '\\$1') : text
      field.setRangeText(target, match.index, end, 'end')
      field.dispatchEvent(new Event('input', { bubbles: true }))
    },
  }
}

type Props = {
  entities: EditorEntity[]
  files: VaultFile[]
  loading: boolean
  create: (target: FieldTarget) => void
}

// Beat forms are native dialogs, while scene forms are React dialogs.
// Limit delegated input handling to explicitly marked controls in either form.
export function StoryFieldLinks({ entities, files, loading, create }: Props) {
  const [target, setTarget] = useState<FieldTarget>()
  const [parent, expand] = useState<number>()
  const [selected, select] = useState(0)
  const menu = useRef<HTMLDivElement>(null)
  useEffect(() => {
    function update(event: Event) {
      const field = event.target
      if (
        !(field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement) ||
        !field.dataset.storyLinks
      )
        return
      expand(undefined)
      select(0)
      setTarget(event instanceof InputEvent && event.isComposing ? undefined : trigger(field))
    }
    document.addEventListener('input', update)
    return () => document.removeEventListener('input', update)
  }, [])

  const open = !!target
  const choices = useMemo(() => (open ? linkCatalog(entities, files) : []), [open, entities, files])
  const results = useMemo(() => {
    if (!target) return []
    const { items, exact } = suggestLinks(choices, target.name, target.mention, target.only ?? 'all')
    if (!loading && !exact && /[\p{L}\p{N}]/u.test(target.name) && !target.name.includes('--')) {
      const type = target.only === 'person' ? 'character' : target.only === 'place' ? 'place' : 'sheet'
      items.push({
        label: 'Create ' + type + ' “' + target.name + '”',
        target: target.name,
        detail: '+',
        kind: 'create',
      })
    }
    return items
  }, [target, choices, loading])

  const options =
    parent !== undefined && results[parent]?.aliases?.length ? expandAliases(results[parent]) : results
  function showAliases(index: number) {
    expand(index)
    select(1)
  }
  const active = Math.min(selected, options.length - 1)
  function choose(index: number) {
    if (!target || !options[index]) return
    setTarget(undefined)
    const item = options[index]
    if (item.kind === 'create') create(target)
    else target.insert(item.target, item.alias)
  }

  useLayoutEffect(() => {
    const popup = menu.current
    if (!target || !popup) return
    const { field } = target
    const rect = field.getBoundingClientRect()
    const above = rect.top > innerHeight - rect.bottom
    popup.style.width = Math.min(rect.width, innerWidth - 16) + 'px'
    popup.style.left = Math.max(8, Math.min(rect.left, innerWidth - rect.width - 8)) + 'px'
    popup.style.maxHeight = Math.min(220, (above ? rect.top : innerHeight - rect.bottom) - 12) + 'px'
    popup.style.top = above ? 'auto' : rect.bottom + 4 + 'px'
    popup.style.bottom = above ? innerHeight - rect.top + 4 + 'px' : 'auto'
    if (!popup.matches(':popover-open')) popup.showPopover()
    field.setAttribute('aria-controls', popup.id)
    field.setAttribute('aria-autocomplete', 'list')
    const dismiss = () => setTarget(undefined)
    function scroll(event: Event) {
      if (event.target !== popup) dismiss()
    }
    field.addEventListener('blur', dismiss)
    field.addEventListener('click', dismiss)
    window.addEventListener('resize', dismiss)
    window.addEventListener('scroll', scroll, true)
    return () => {
      field.removeAttribute('aria-controls')
      field.removeAttribute('aria-autocomplete')
      field.removeAttribute('aria-activedescendant')
      field.removeEventListener('blur', dismiss)
      field.removeEventListener('click', dismiss)
      window.removeEventListener('resize', dismiss)
      window.removeEventListener('scroll', scroll, true)
    }
  }, [target])

  useLayoutEffect(() => {
    if (!target) return
    const { field } = target
    const current = menu.current?.querySelector<HTMLElement>('[aria-selected=true]')
    if (current) {
      field.setAttribute('aria-activedescendant', current.id)
      current.scrollIntoView({ block: 'nearest' })
    } else field.removeAttribute('aria-activedescendant')
    function key(event: Event) {
      if (!(event instanceof KeyboardEvent) || event.isComposing) return
      if (event.key === 'Escape') setTarget(undefined)
      else if (event.key === 'ArrowLeft' && parent !== undefined) {
        select(parent)
        expand(undefined)
      } else if (
        (event.key === 'ArrowRight' || (event.key === 'Tab' && !event.shiftKey)) &&
        options[active]?.aliases?.length
      ) {
        showAliases(active)
      } else if (event.key === 'Enter') {
        if (active >= 0) choose(active)
        else if (!loading) setTarget(undefined)
      } else if (options.length && ['ArrowDown', 'ArrowUp'].includes(event.key))
        select((active + (event.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length)
      else {
        if (['ArrowLeft', 'ArrowRight', 'Home', 'End', 'Tab'].includes(event.key)) setTarget(undefined)
        return
      }
      event.preventDefault()
      event.stopPropagation()
    }
    field.addEventListener('keydown', key)
    return () => field.removeEventListener('keydown', key)
  })

  const dialog = target?.field.closest('dialog')
  if (!dialog) return null
  return createPortal(
    <div
      id="story-field-links"
      ref={menu}
      popover="manual"
      role="listbox"
      aria-label="Story Bible suggestions"
      onMouseDown={(event) => event.preventDefault()}
    >
      {!options.length && <div role="status">{loading ? 'Loading Story Bible…' : 'No matching sheets'}</div>}
      {options.map((item, i) => (
        <div
          role="option"
          id={'story-choice-' + i}
          key={i}
          aria-selected={i === active}
          onClick={() => choose(i)}
        >
          <span>{item.label}</span>
          <small>{item.detail}</small>
          {!!item.aliases?.length && (
            <button
              type="button"
              tabIndex={-1}
              aria-label={'Show aliases for ' + item.label}
              title="Show aliases (Tab or →)"
              onClick={(event) => {
                event.stopPropagation()
                showAliases(i)
              }}
            >
              ›
            </button>
          )}
        </div>
      ))}
    </div>,
    dialog,
  )
}
