import { jumpToAppearance } from './Appearances'
import { useEffect, useRef, useState, type RefObject } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { TextSelection } from '@milkdown/kit/prose/state'
import type { EditorHandle } from './EditorPane'
import type { Appearance, Backlink, EditorEntity, EditorIndex, VaultFile, VaultSnapshot } from './types/vault'

export function useVaultLinks(vault: VaultSnapshot | null, signal: number, session: number) {
  const request = useRef(0)
  const [data, setData] = useState<EditorIndex>()
  const [warning, setWarning] = useState('')
  useEffect(() => { setData(undefined); setWarning('') }, [session])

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
    return () => { request.current++; clearTimeout(timer) }
  }, [vault, signal])
  return { snapshot: data, loading: !data && !warning, unavailable: !data && !!warning, entities: data?.entities ?? [], warning, rebuild: () => load('rebuild_db_index') }
}

export function SavedLinks({ catalog, current, files, go }: {
  catalog: ReturnType<typeof useVaultLinks>
  current: VaultFile
  files: VaultFile[]
  go: (file: VaultFile, link: Backlink) => void
}) {
  const linked = catalog.entities.filter(entity => entity.links.some(link => link.path === current.path))
  return <section aria-label="Saved wikilinks">
    <h3>Saved wikilinks</h3>
    {catalog.warning && <small>{catalog.warning}</small>}
    {!linked.length && <p>No saved links in this chapter.</p>}
    {linked.map(entity => <details key={entity.key}>
      <summary>{entity.name} · {entity.links.length}</summary>
      <small>Backlinks across the vault</small>
      {entity.links.map((link, i) => {
        const source = files.find(file => file.path === link.path)
        return <button key={i} disabled={!source} title={link.path} onClick={() => source && go(source, link)}>
          {source?.navigation.title || link.path} · {link.line ? 'Line ' + link.line : 'Properties'}
        </button>
      })}
    </details>)}
  </section>
}

// Markdown line numbers include YAML. Locate the same occurrence in rendered prose.
export function jumpToLink(editor: EditorHandle, file: VaultFile, link: Backlink | Appearance) {
  if ('scene' in link) return jumpToAppearance(editor, link)
  if (!link.line) return
  const header = file.frontmatter ? file.frontmatter.trimEnd().split('\n').length + 2 : 0
  const prefix = file.body.split('\n').slice(0, Math.max(0, link.line - header - 1)).join('\n')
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
      if (skip-- === 0) { start = pos + 1 + i; break }
    }
    return false
  })
  if (start < 0) return
  view.dispatch(tr.setSelection(TextSelection.create(doc, start, start + needle.length)).scrollIntoView())
  view.focus()
}

const normalize = (text: string) => text.normalize().toLowerCase().trim().replace(/\s+/g, ' ')

type LinkChoice = { label: string, target: string, alias?: string }

export function LinkCompletion({ editor, entities }: {
  editor: RefObject<EditorHandle | null>
  entities: EditorEntity[]
}) {
  const choose = useRef<(index: number) => void>(null)
  const [menu, setMenu] = useState<{ items: LinkChoice[], selected: number, left: number, top: number }>()
  useEffect(() => {
    const view = editor.current?.view
    if (!view) return
    let handle: ((event: KeyboardEvent) => void) | undefined
    const close = () => {
      handle = undefined
      choose.current = null
      setMenu(undefined)
    }
    function update() {
      if (!view?.hasFocus() || view.composing) return close()
      const { empty, $from } = view.state.selection
      if (!empty || $from.parent.type.spec.code || $from.marks().some(mark => mark.type.spec.code)) return close()
      const prefix = $from.parent.textBetween(0, $from.parentOffset, '', '\n')
      const bracket = /\[\[([^\[\]\n|#]*)$/.exec(prefix)
      const mention = /(?:^|[\s(\["'“‘—])@([^\s@\[\]|#]*)$/.exec(prefix)
      const raw = bracket?.[1] ?? mention?.[1]
      if (raw === undefined || (!bracket && /\.[a-z]{2,}$/i.test(raw))) return close()
      const query = normalize(raw)
      const matches = entities.filter(e => [e.name, e.key, ...e.aliases].some(s => normalize(s).includes(query)))
      const exact = matches.find(e => [e.name, e.key, ...e.aliases].some(s => normalize(s) === query))
      const ordered = exact ? [exact, ...matches.filter(e => e !== exact)] : matches
      const items: LinkChoice[] = ordered.slice(0, 6).map(item => ({
        label: item.name,
        target: normalize(item.name) === item.key ? item.name : item.key,
        alias: item.aliases.find(name => normalize(name) === query),
      }))
      if (!bracket && !exact && /[\p{L}\p{N}]/u.test(raw)) {
        items.push({ label: 'Create [[' + raw + ']]', target: raw })
      }
      if (!items.length) return close()
      const { left, bottom, top } = view.coordsAtPos($from.pos)
      let selected = 0
      const render = () => setMenu({ items, selected, left: Math.max(4, Math.min(left, innerWidth - 264)),
        top: bottom + items.length * 38 < innerHeight ? bottom + 4 : Math.max(0, top - items.length * 38 - 8) })
      render()
      const state = view.state
      choose.current = i => {
        if (view.state.doc !== state.doc || !view.state.selection.eq(state.selection)) return close()
        const { target, alias } = items[i]
        // Hidden delimiters can put the caret inside an existing target.
        // Replace its remaining text too, then position the caret in the new doc.
        const suffix = $from.parent.textBetween($from.parentOffset, $from.parent.content.size, '', '\n')
        const remaining = bracket ? /^[^\[\]\n]*\]\]/.exec(suffix)?.[0] ?? '' : ''
        const start = $from.pos - raw.length - (bracket ? 2 : 1)
        const link = '[[' + target + (alias ? '|' + alias : '') + ']]'
        const tr = view.state.tr.insertText(link, start, $from.pos + remaining.length)
        tr.setSelection(TextSelection.create(tr.doc, start + link.length))
        view.dispatch(tr.scrollIntoView())
        close()
      }
      handle = event => {
        if (event.isComposing || !['ArrowUp','ArrowDown','Enter','Tab','Escape'].includes(event.key)) return
        event.preventDefault()
        event.stopImmediatePropagation()
        if (event.key === 'Escape') close()
        else if (event.key === 'Enter' || event.key === 'Tab') choose.current?.(selected)
        else { selected = (selected + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length; render() }
      }
    }
    const key = (event: KeyboardEvent) => handle?.(event)
    view.dom.addEventListener('keydown', key, true)
    view.dom.addEventListener('blur', close)
    document.addEventListener('selectionchange', update)
    update()
    return () => {
      view.dom.removeEventListener('keydown', key, true)
      view.dom.removeEventListener('blur', close)
      document.removeEventListener('selectionchange', update)
      close()
    }
  }, [editor, entities])
  return menu && <div className="wikilinks" role="listbox" aria-label="Wikilinks" style={{ left: menu.left, top: menu.top }}>
    {menu.items.map((item, i) => <div role="option" aria-selected={menu.selected === i} onMouseDown={event => { event.preventDefault(); choose.current?.(i) }} key={item.target}>{item.label}</div>)}
  </div>
}
