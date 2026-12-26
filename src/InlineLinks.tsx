import { highlight, insertEntityLink, type EntityTarget, type Highlights } from './entityLinks'
import { useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { TextSelection } from '@milkdown/kit/prose/state'
import { Decoration, DecorationSet, type EditorProps } from '@milkdown/kit/prose/view'
import type { Node } from '@milkdown/kit/prose/model'
import type { EditorHandle } from './EditorPane'
import type { EditorEntity, VaultFile } from './types/vault'

const key = (name: string) => name.normalize().toLowerCase().normalize().trim().replace(/\s+/g, ' ')

interface Link {
  from: number
  to: number
  label: string
  target: string
  offset: number
}

export function scan(block: Node) {
  const links: Link[] = []
  const text = block.textBetween(0, block.content.size, '', '\n')
  for (const match of text.matchAll(/(?<![\\!])\[\[([^\[\]\n]+)\]\]/g)) {
    const [reference, ...display] = match[1].split('|')
    const target = reference.split('#')[0].trim()
    const caption = display.join('|').trim()
    const label = caption || target
    const from = match.index, to = from + match[0].length
    if (!target) continue
    let code = false
    block.nodesBetween(from, to, node => {
      if (node.marks.some(mark => mark.type.spec.code || ['inlineCode', 'link'].includes(mark.type.name))) code = true
    })
    const offset = caption ? match[0].lastIndexOf(caption) : 2 + reference.indexOf(target)
    if (!code) links.push({ from, to, target, label, offset })
  }
  return links
}

type Menu = Link & { x: number, y: number, sheet?: VaultFile, doc: Node }

export function InlineLinks({ editor, entities, files, open, highlights, choose, createSheet }: {
  createSheet: (target: string) => void
  highlights?: Highlights
  choose: (target: EntityTarget) => void
  editor: RefObject<EditorHandle | null>
  entities: EditorEntity[]
  files: VaultFile[]
  open: (file: VaultFile) => void
}) {
  const [menu, setMenu] = useState<Menu>()
  const popup = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const view = editor.current?.view
    if (!view) return
    // Restore the original provider only on unmount. Removing decorations
    // between catalog refreshes replaces DOM nodes under the live selection.
    const previous = view.props.decorations
    return () => {
      if (!view.isDestroyed) view.setProps({ decorations: previous })
    }
  }, [editor])
  useLayoutEffect(() => {
    const view = editor.current?.view
    if (!view) return
    const catalog = new Map<string, EditorEntity>()
    for (const entity of entities) {
      catalog.set(entity.key, entity)
      for (const alias of entity.aliases) catalog.set(key(alias), entity)
    }
    const sheets = new Map<string, VaultFile>()
    const previews = new Map<VaultFile, string>()
    for (const file of files) {
      if (!file.path.startsWith('StoryBible/')) continue
      const name = file.navigation.title || file.path.split('/').pop()!.replace(/\.md$/i, '').replace(/[-_]/g, ' ')
      sheets.set(key(name), file)
      previews.set(file, file.body.slice(0, 300).replace(/\s+/g, ' ').trim().slice(0, 160))
    }
    // ProseMirror reuses immutable blocks across transactions.
    const cache = new WeakMap<Node, Link[]>()
    let locations = new Map<string, Link>()
    function sheetFor(link: Link) {
      const name = key(link.target)
      const entity = catalog.get(name)
      return sheets.get(entity?.key ?? name) ?? sheets.get(key(entity?.name ?? link.target))
    }
    function locate(event: MouseEvent) {
      const span = (event.target as HTMLElement).closest<HTMLElement>('[data-reference]')
      return span && locations.get(span.dataset.reference!)
    }
    const props: EditorProps = {
      decorations({ doc, selection }) {
        locations = new Map()
        const decorations: Decoration[] = []
        doc.descendants((block, pos) => {
          if (!block.isTextblock) return true
          if (block.type.spec.code) return false
          for (const hit of highlights?.get(block) ?? []) {
            const from = pos + 1 + hit.start, to = pos + 1 + hit.end
            decorations.push(highlight(hit, from, to))
          }
          const links = cache.get(block) ?? scan(block)
          cache.set(block, links)
          for (const link of links) {
            const from = pos + 1 + link.from, to = pos + 1 + link.to
            const entity = catalog.get(key(link.target))
            const sheet = sheetFor(link)
            const kind = entity?.kind && entity.kind !== 'unknown' ? entity.kind :
              sheet ? (sheet.path.startsWith('StoryBible/Places/') ? 'place' : 'person') : 'unknown'
            const editing = selection.empty && selection.from > from && selection.from < to
            const syntax = { class: editing ? 'wiki-syntax editing' : 'wiki-syntax' }
            const start = from + link.offset, end = start + link.label.length
            locations.set(String(from), { ...link, from, to })
            const preview = sheet && previews.get(sheet)
            decorations.push(
              Decoration.inline(from, start, syntax),
              Decoration.inline(start, end, {
                class: 'wiki-reference wiki-' + kind,
                'data-reference': String(from),
                title: [entity?.name ?? link.target, preview, sheet ? '⌘ / Ctrl + click to open' : 'Right-click to create a sheet'].filter(Boolean).join('\n'),
              }),
              Decoration.inline(end, to, syntax),
            )
          }
          return false
        })
        return DecorationSet.create(doc, decorations)
      },
    }
    function click(event: MouseEvent) {
      if (!event.metaKey && !event.ctrlKey) return
      const link = locate(event)
      const sheet = link && sheetFor(link)
      if (sheet) {
        event.preventDefault()
        open(sheet)
      }
    }
    function context(event: MouseEvent) {
      const link = locate(event)
      if (!link || !view) return
      event.preventDefault()
      setMenu({ ...link, doc: view.state.doc, sheet: sheetFor(link), x: event.clientX, y: event.clientY })
    }
    // Browsers can place new text before a display:none closing delimiter at
    // the end of a paragraph. Use the logical selection at that boundary.
    function insert(event: InputEvent) {
      if (!view || event.inputType !== 'insertText' || !event.data || event.isComposing || !event.cancelable) return
      const { selection, tr } = view.state
      if (!selection.empty) return
      for (const link of locations.values()) {
        if (selection.from !== link.to && selection.from !== link.from) continue
        event.preventDefault()
        view.dispatch(tr.insertText(event.data).scrollIntoView())
        return
      }
    }
    // End must clear the editing decoration even when the closing brackets
    // are at the very end of the line and the browser stops inside the span.
    function endLink(event: KeyboardEvent) {
      if (!view || event.key !== 'End' || event.shiftKey || event.metaKey || event.ctrlKey || event.altKey) return
      const { selection, doc, tr } = view.state
      if (!selection.empty || !selection.$from.parent.isTextblock) return
      const end = selection.$from.end()
      for (const link of locations.values()) {
        if (link.to !== end || selection.from <= link.from || selection.from >= end) continue
        if (view.coordsAtPos(selection.from).top !== view.coordsAtPos(end).top) return
        event.preventDefault()
        view.dispatch(tr.setSelection(TextSelection.create(doc, end)).scrollIntoView())
        return
      }
    }
    // Capture only recognized ranges. Proofing keeps Mod+. everywhere else.
    const linkEntity = (event: KeyboardEvent) => {
      if (event.key !== '.' || !(event.ctrlKey || event.metaKey) || event.shiftKey ||
          event.altKey || event.isComposing || !view.editable) return
      const { doc, selection: { $from, $to } } = view.state
      if (!$from.sameParent($to)) return
      const hit = highlights?.get($from.parent)?.find(item =>
        $from.parentOffset >= item.start && $to.parentOffset <= item.end)
      if (!hit) return
      const target = { view, doc, hit, from: $from.start() + hit.start, to: $from.start() + hit.end }
      event.preventDefault()
      event.stopImmediatePropagation()
      if (event.repeat) return
      if (target.hit.known) insertEntityLink(target, target.hit.name)
      else choose(target)
    }
    view.setProps(props)
    view.dom.addEventListener('keydown', linkEntity, true)
    view.dom.addEventListener('keydown', endLink)
    view.dom.addEventListener('beforeinput', insert, true)
    view.dom.addEventListener('click', click)
    view.dom.addEventListener('contextmenu', context)
    return () => {
      view.dom.removeEventListener('keydown', linkEntity, true)
      view.dom.removeEventListener('keydown', endLink)
      view.dom.removeEventListener('beforeinput', insert, true)
      view.dom.removeEventListener('click', click)
      view.dom.removeEventListener('contextmenu', context)
    }
  }, [editor, entities, files, open, highlights, choose])

  useLayoutEffect(() => {
    if (!menu) return
    const dismiss = (event: MouseEvent) => {
      if (!popup.current?.contains(event.target as HTMLElement)) setMenu(undefined)
    }
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { setMenu(undefined); editor.current?.focus() }
    }
    document.addEventListener('mousedown', dismiss)
    document.addEventListener('keydown', escape)
    return () => {
      document.removeEventListener('mousedown', dismiss)
      document.removeEventListener('keydown', escape)
    }
  }, [menu, editor])

  if (!menu) return null
  function change(link: Menu, remove: boolean) {
    setMenu(undefined)
    const view = editor.current?.view
    if (!view || view.state.doc !== link.doc) return
    const { tr, doc } = view.state
    if (remove) tr.insertText(link.label, link.from, link.to)
    else tr.setSelection(TextSelection.create(doc, link.from + 2))
    view.dispatch(tr.scrollIntoView())
    view.focus()
  }
  return <div ref={popup} className="wiki-menu" style={{ left: Math.min(menu.x, innerWidth - 196), top: Math.min(menu.y, innerHeight - 136) }}>
    {menu.sheet ? <button onClick={() => { setMenu(undefined); open(menu.sheet!) }}>Open Story Bible</button>
      : <button onClick={() => { setMenu(undefined); createSheet(menu.target) }}>Create sheet…</button>}
    <button onClick={() => change(menu, false)}>Edit link</button>
    <button onClick={() => change(menu, true)}>Remove link</button>
  </div>
}
