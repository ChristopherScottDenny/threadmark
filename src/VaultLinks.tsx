import { jumpToAppearance } from './Appearances'
import { expandAliases, linkCatalog, linkText, suggestLinks, type LinkChoice } from './linkSuggestions'
import type { EntityTarget } from './entityLinks'
import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { TextSelection } from '@milkdown/kit/prose/state'
import type { EditorHandle } from './EditorPane'
import type { Appearance, Backlink, EditorEntity, EditorIndex, VaultFile, VaultSnapshot } from './types/vault'

const emptyEntities: EditorEntity[] = []

export function useVaultLinks(vault: VaultSnapshot | null, signal: number, session: number) {
  const request = useRef(0)
  const invalidate = () => {
    request.current++
  }
  const [data, setData] = useState<EditorIndex>()
  const [warning, setWarning] = useState('')
  useEffect(() => {
    setData(undefined)
    setWarning('')
  }, [session])

  async function load(command: 'editor_index' | 'rebuild_db_index') {
    const token = ++request.current
    try {
      const result = await invoke<EditorIndex>(command)
      if (token !== request.current) return
      setData(result)
      setWarning(result.skipped.length ? 'Skipped files: ' + result.skipped.join(', ') : '')
    } catch (reason) {
      if (token !== request.current) return
      setData(undefined)
      setWarning('Link index unavailable. ' + String(reason))
      if (command === 'rebuild_db_index') throw reason
    }
  }
  useEffect(() => {
    if (!vault) return
    const timer = setTimeout(() => void load('editor_index'), 150)
    return () => {
      invalidate()
      clearTimeout(timer)
    }
  }, [vault, signal])
  return {
    snapshot: data,
    loading: !data && !warning,
    unavailable: !data && !!warning,
    entities: data?.entities ?? emptyEntities,
    warning,
    rebuild: () => load('rebuild_db_index'),
  }
}

// Markdown line numbers include YAML. Locate the same occurrence in rendered prose.
export function jumpToLink(editor: EditorHandle, file: VaultFile, link: Backlink | Appearance) {
  if ('scene' in link) return jumpToAppearance(editor, link)
  if (!link.line) return
  const header = file.frontmatter ? file.frontmatter.trimEnd().split('\n').length + 2 : 0
  const prefix = file.body
    .split('\n')
    .slice(0, Math.max(0, link.line - header - 1))
    .join('\n')
  const needle = '[[' + link.target
  let skip = prefix.split(needle).length - 1
  const { view } = editor
  const { doc, tr } = view.state
  let start = -1
  doc.descendants((node, pos) => {
    if (start >= 0) return false
    if (!node.isTextblock) return true
    const text = node.textBetween(0, node.content.size, '', ' ')
    for (let i = text.indexOf(needle); i >= 0; i = text.indexOf(needle, i + needle.length)) {
      if (skip-- === 0) {
        start = pos + 1 + i
        break
      }
    }
    return false
  })
  if (start < 0) return
  view.dispatch(tr.setSelection(TextSelection.create(doc, start, start + needle.length)).scrollIntoView())
  view.focus()
}

function ChoiceIcon({ kind }: { kind: LinkChoice['kind'] }) {
  return (
    <svg
      width="17"
      height="17"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {kind === 'create' ? (
        <path d="M12 5v14M5 12h14" />
      ) : kind === 'object' ? (
        <path d="M12 2 22 7v10l-10 5-10-5V7z M2 7l10 5 10-5 M12 12v10" />
      ) : kind === 'place' ? (
        <>
          <path d="M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0Z" />
          <circle cx="12" cy="10" r="2.5" />
        </>
      ) : kind === 'person' ? (
        <>
          <circle cx="12" cy="8" r="4" />
          <path d="M4 21a8 8 0 0 1 16 0" />
        </>
      ) : (
        <path d="M10 5H5v14h5M14 5h5v14h-5" />
      )}
    </svg>
  )
}

export function LinkCompletion({
  editor,
  entities,
  files,
  open,
  create,
}: {
  editor: RefObject<EditorHandle | null>
  entities: EditorEntity[]
  files: VaultFile[]
  open: (file: VaultFile) => void
  create: (target: EntityTarget) => void
}) {
  const choose = useRef<(index: number, inspect?: boolean) => void>(null)
  const expand = useRef<((index: number) => void) | null>(null)
  const dismissed = useRef<{ doc: EntityTarget['doc']; pos: number } | null>(null)
  const expanded = useRef<{ doc: EntityTarget['doc']; pos: number; target: string; alias?: string } | null>(
    null,
  )
  const showSheet = useEffectEvent(open)
  const menuRef = useRef<HTMLDivElement>(null)
  const [menu, setMenu] = useState<{ items: LinkChoice[]; selected: number; left: number; top: number }>()
  useLayoutEffect(() => {
    menuRef.current?.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest' })
  }, [menu])
  useEffect(() => {
    const choices = linkCatalog(entities, files)
    const view = editor.current?.view
    if (!view) return
    let handle: ((event: KeyboardEvent) => void) | undefined
    const reset = () => {
      handle = undefined
      choose.current = null
      expand.current = null
      setMenu(undefined)
    }
    const close = () => {
      expanded.current = null
      reset()
    }
    function update() {
      if (!view?.hasFocus() || view.composing) return close()
      const { empty, $from } = view.state.selection
      if (empty && dismissed.current?.doc === view.state.doc && dismissed.current.pos === $from.pos)
        return close()
      dismissed.current = null
      if (!empty || $from.parent.type.spec.code || $from.marks().some((mark) => mark.type.spec.code))
        return close()
      const prefix = $from.parent.textBetween(0, $from.parentOffset, '', '\n')
      const bracket = /\[\[([^[\]\n|#]*)$/.exec(prefix)
      const mention = /(?:^|[\s(["'“‘—])@([^\s@[\]|#]*)$/.exec(prefix)
      const raw = bracket?.[1] ?? mention?.[1]
      if (raw === undefined || (!bracket && /\.[a-z]{2,}$/i.test(raw))) return close()
      const { items: results, exact } = suggestLinks(choices, raw, !bracket)
      let items = results
      const name = raw.trim()
      if (!exact && /[\p{L}\p{N}]/u.test(name)) {
        if (!bracket)
          items.push({
            label: 'Link [[' + name + ']]',
            target: name,
            detail: 'Without a sheet',
            kind: 'link',
          })
        items.push({
          label: 'Create “' + name + '”',
          target: name,
          detail: 'New character, place or item',
          kind: 'create',
        })
      }
      if (!items.length) return close()
      const { left, bottom, top } = view.coordsAtPos($from.pos)
      let selected = 0
      // A delayed index refresh can replace the results between Tab and Enter.
      const previous = expanded.current
      let parent =
        previous?.doc === view.state.doc && previous.pos === $from.pos
          ? results.findIndex((item) => item.target === previous.target && item.aliases?.length)
          : -1
      if (parent >= 0) {
        items = expandAliases(results[parent])
        selected = Math.max(
          0,
          items.findIndex((item) => item.alias === previous?.alias),
        )
      }
      const render = () => {
        expanded.current =
          parent < 0
            ? null
            : {
                doc: view.state.doc,
                pos: $from.pos,
                target: results[parent].target,
                alias: items[selected].alias,
              }
        const height = Math.min(82 + items.length * 48, innerHeight * 0.48)
        setMenu({
          items,
          selected,
          left: Math.max(6, Math.min(left, innerWidth - 342)),
          top: bottom + height + 8 < innerHeight ? bottom + 6 : Math.max(4, top - height - 6),
        })
      }
      expand.current = (i) => {
        if (!items[i]?.aliases?.length) return
        parent = i
        items = expandAliases(items[i])
        selected = 1
        render()
      }
      render()
      const state = view.state
      choose.current = (i, inspect) => {
        if (view.state.doc !== state.doc || !view.state.selection.eq(state.selection)) return close()
        const { target, sheet, kind, alias } = items[i]
        if (inspect && sheet) {
          close()
          showSheet(sheet)
          return
        }
        // Hidden delimiters can put the caret inside an existing target.
        // Replace its remaining text too, then position the caret in the new doc.
        const suffix = $from.parent.textBetween($from.parentOffset, $from.parent.content.size, '', '\n')
        const remaining = bracket ? (/^[^[\]\n]*\]\]/.exec(suffix)?.[0] ?? '') : ''
        const start = $from.pos - raw.length - (bracket ? 2 : 1)
        if (kind === 'create') {
          close()
          create({
            view,
            doc: state.doc,
            from: start,
            to: $from.pos + remaining.length,
            hit: { text: target },
          })
          return
        }
        const link = linkText(target, alias)
        const tr = view.state.tr.insertText(link, start, $from.pos + remaining.length)
        tr.setSelection(TextSelection.create(tr.doc, start + link.length))
        view.dispatch(tr.scrollIntoView())
        close()
      }
      handle = (event) => {
        if (
          event.isComposing ||
          !['ArrowUp', 'ArrowDown', 'ArrowRight', 'ArrowLeft', 'Enter', 'Tab', 'Escape'].includes(event.key)
        )
          return
        if (event.key === 'ArrowLeft' && parent < 0) return
        if (event.key === 'ArrowRight' && !items[selected]?.aliases?.length) return
        // Rapid arrow presses can move the caret before selectionchange fires.
        // Rebuild the choices for that position before accepting a keyboard action.
        if (view.state.doc !== state.doc || !view.state.selection.eq(state.selection)) {
          update()
          return handle?.(event)
        }
        event.preventDefault()
        event.stopImmediatePropagation()
        if (event.key === 'ArrowLeft') {
          items = results
          selected = parent
          parent = -1
          render()
        } else if ((event.key === 'Tab' || event.key === 'ArrowRight') && items[selected].aliases?.length) {
          expand.current?.(selected)
        } else if (event.key === 'Escape') {
          dismissed.current = { doc: view.state.doc, pos: $from.pos }
          close()
        } else if (event.key === 'Enter' || event.key === 'Tab')
          choose.current?.(selected, event.key === 'Enter' && (event.metaKey || event.ctrlKey))
        else {
          selected = (selected + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length
          render()
        }
      }
    }
    const key = (event: KeyboardEvent) => handle?.(event)
    view.dom.addEventListener('keydown', key, true)
    view.dom.addEventListener('blur', close)
    document.addEventListener('selectionchange', update)
    const onScroll = (event: Event) => {
      if (!menuRef.current?.contains(event.target as Node)) close()
    }
    window.addEventListener('scroll', onScroll, true)
    window.addEventListener('resize', close)
    update()
    return () => {
      view.dom.removeEventListener('keydown', key, true)
      view.dom.removeEventListener('blur', close)
      document.removeEventListener('selectionchange', update)
      window.removeEventListener('scroll', onScroll, true)
      window.removeEventListener('resize', close)
      reset()
    }
  }, [editor, entities, files, create])
  if (!menu) return null
  const shortcut = /Mac/.test(navigator.platform) ? '⌘↵' : 'Ctrl+Enter'
  return (
    <div
      className="wikilinks"
      ref={menuRef}
      style={{ left: menu.left, top: menu.top }}
      onMouseDown={(event) => event.preventDefault()}
    >
      <div className="wiki-heading">Story Bible</div>
      <div role="listbox" aria-label="Wikilinks">
        {menu.items.map((item, i) => (
          <div className="wiki-choice" key={JSON.stringify([item.kind, item.target, item.alias])}>
            <div
              role="option"
              aria-label={item.alias ? item.label + ' · ' + item.detail : item.label}
              aria-selected={menu.selected === i}
              onClick={() => choose.current?.(i)}
            >
              <span className={'wiki-icon ' + item.kind}>
                <ChoiceIcon kind={item.kind} />
              </span>
              <span className="wiki-copy">
                <strong>{item.label}</strong>
                <small>{item.detail}</small>
              </span>
            </div>
            {!!item.aliases?.length && (
              <button
                className="show-aliases"
                type="button"
                tabIndex={-1}
                aria-label={'Show aliases for ' + item.label}
                title="Show aliases (Tab or →)"
                onClick={() => expand.current?.(i)}
              >
                ›
              </button>
            )}
            {item.sheet && (
              <button
                type="button"
                tabIndex={-1}
                aria-label={
                  'Open ' + item.label + (item.alias ? ' · ' + item.target : '') + ' in Story Bible'
                }
                title={'Open in Story Bible (' + shortcut + ')'}
                onClick={() => choose.current?.(i, true)}
              >
                <svg
                  width="16"
                  height="16"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M14 4h6v6M20 4l-9 9M10 5H5a1 1 0 0 0-1 1v13a1 1 0 0 0 1 1h13a1 1 0 0 0 1-1v-5" />
                </svg>
              </button>
            )}
          </div>
        ))}
      </div>
      <div className="wiki-hints">
        <span>↑↓ Navigate</span>
        <span>↵ {menu.items[menu.selected].kind === 'create' ? 'Create' : 'Link'}</span>
        {!!menu.items[menu.selected].aliases?.length && <span>Tab Aliases</span>}
        {menu.items[menu.selected].sheet && <span>{shortcut} Open</span>}
      </div>
    </div>
  )
}
