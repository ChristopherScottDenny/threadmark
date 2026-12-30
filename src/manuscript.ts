import { readAnnotation, writeAnnotation } from './annotations'
import { Fragment, Slice, type Node } from '@milkdown/kit/prose/model'
import { closeHistory, undo, redo } from '@milkdown/kit/prose/history'
import { setBlockType, toggleMark, wrapIn } from '@milkdown/kit/prose/commands'
import type { Command } from '@milkdown/kit/prose/state'
import type { EditorView } from '@milkdown/kit/prose/view'
import { TextSelection } from "@milkdown/kit/prose/state"

function dividerNode(view: EditorView, chapter: boolean, pos: number) {
  const { doc, schema } = view.state
  if (!chapter) return schema.nodes.hr.create()
  let number = 2
  doc.forEach((node, offset) => {
    if (offset < pos && node.type === schema.nodes.heading && node.attrs.level === 1) number++
  })
  return schema.nodes.heading.create({ level: 1 }, schema.text('Chapter ' + number))
}

export function runFormat(action: string, view: EditorView) {
  if (action === 'scene' || action === 'chapter') {
    const { selection, tr, schema } = view.state
    const divider = dividerNode(view, action === 'chapter', selection.from)
    // Split at the caret and keep any selected manuscript text intact.
    tr.insert(selection.to, divider)
    // ProseMirror can move a block insertion outside the current paragraph.
    let after = -1
    tr.doc.descendants((node, pos) => {
      if (node === divider) after = pos + node.nodeSize
      return after < 0
    })
    if (after < 0) return
    if (after === tr.doc.content.size) tr.insert(after, schema.nodes.paragraph.create())
    tr.setSelection(TextSelection.near(tr.doc.resolve(after), 1))
    view.dispatch(closeHistory(tr).scrollIntoView())
    return
  }
  const { schema } = view.state
  const commands: Record<string, Command> = {
    undo, redo,
    strike: toggleMark(schema.marks.strike_through),
    quote: wrapIn(schema.nodes.blockquote),
    bold: toggleMark(schema.marks.strong),
    italic: toggleMark(schema.marks.emphasis),
    code: toggleMark(schema.marks.inlineCode),
    '0': setBlockType(schema.nodes.paragraph),
  }
  const command = /^[1-6]$/.test(action)
    ? setBlockType(schema.nodes.heading, { level: Number(action) })
    : commands[action]
  if (!command) return
  view.focus()
  command(view.state, tr => view.dispatch(closeHistory(tr)), view)
}

function formatShortcut(event: KeyboardEvent, view: EditorView) {
  if (!(event.metaKey || event.ctrlKey) || event.getModifierState('AltGraph')) return false
  const key = event.key.toLowerCase()
  let action: string | undefined
  if (event.altKey && !event.shiftKey && /^Digit[0-6]$/.test(event.code)) {
    action = event.code.slice(-1)
  } else if (!event.altKey) {
    if (event.shiftKey && event.code === 'KeyX') action = 'strike'
    else if (event.shiftKey && event.code === 'Period') action = 'quote'
    else if (key === 'z') action = event.shiftKey ? 'redo' : 'undo'
    else if (!event.shiftKey) action = new Map([['b','bold'], ['i','italic'], ['e','code']]).get(key)
  }
  if (!action) return false
  event.preventDefault()
  event.stopImmediatePropagation()
  runFormat(action, view)
  return true
}

// Keep the schema intact for existing documents. Intercept creation before
// Milkdown's code and LaTeX input rules and clipboard plugin run.
// Preserve IDs on the first paste after a cut, including between split panes.
let cutBeatIds = new Set<string>()

function beatIds(content: Fragment) {
  const ids = new Set<string>()
  content.forEach(node => {
    if (node.type.name === 'beat_marker') {
      const id = readAnnotation('beat', node.attrs.value)?.id
      if (id) ids.add(id)
    }
  })
  return ids
}

function copiedBeats(slice: Slice) {
  const ids = beatIds(slice.content)
  const replacements = new Map([...ids].map(id => [id, crypto.randomUUID()]))
  const nodes: Node[] = []
  slice.content.forEach(node => {
    const value = node.attrs.value
    if (node.type.name === 'beat_marker') {
      const fields = readAnnotation('beat', value)
      if (fields) {
        const id = replacements.get(fields.id ?? '') ?? crypto.randomUUID()
        node = node.type.create({ value: writeAnnotation('beat', value, { ...fields, id }) })
      }
    } else if (node.type.name === 'beat-end_marker') {
      const id = replacements.get(value)
      if (!id) return
      node = node.type.create({ value: id })
    }
    nodes.push(node)
  })
  return new Slice(Fragment.fromArray(nodes), slice.openStart, slice.openEnd)
}

export function proseInput(view: EditorView, parse: (text: string) => Node) {
  const { schema } = view.state
  function paragraphs(text: string) {
    return text.split(/\r\n?|\n/).map(line =>
      schema.nodes.paragraph.create(null, line ? schema.text(line) : null))
  }

  function asProse(content: Fragment): Fragment {
    const nodes: Node[] = []
    let changed = false
    content.forEach(node => {
      if (node.type === schema.nodes.code_block) {
        nodes.push(...paragraphs(node.textContent))
        changed = true
      } else {
        const child = node.isLeaf ? node : node.copy(asProse(node.content))
        nodes.push(child)
        if (child !== node) changed = true
      }
    })
    return changed ? Fragment.fromArray(nodes) : content
  }

  view.setProps({
    handleKeyDown: (_, event) =>
      (event.metaKey || event.ctrlKey) && event.altKey && !event.shiftKey && event.code === 'KeyC',
    handleTextInput: (editor, from, to, text) => {
      const { state } = editor
      if (!/\s$/.test(text)) return false
      const pos = state.doc.resolve(from)
      if (pos.parent.type.spec.code) return false
      const prefix = pos.parent.textBetween(0, pos.parentOffset, '', '\uFFFC')
      if (!/^(?:```[a-z]*|\$\$)\s$/.test(prefix + text)) return false
      editor.dispatch(state.tr.insertText(text, from, to))
      return true
    },
    transformPasted: slice => new Slice(asProse(slice.content), slice.openStart, slice.openEnd),
    // Milkdown parses raw Markdown and VS Code clipboard data after transformPasted.
    handleDOMEvents: {
      cut(editor) {
        cutBeatIds = beatIds(editor.state.selection.content().content)
        return false
      },
      copy() { cutBeatIds.clear(); return false },
    },
    handlePaste: (editor, event, slice) => {
      const data = event.clipboardData
      if (!data || editor.state.selection.$from.parent.type.spec.code) return false
      if (data.getData('text/html') && slice.content.content.some(n => n.type.name === 'beat_marker')) {
        const moving = [...beatIds(slice.content)].some(id => cutBeatIds.has(id))
        cutBeatIds.clear()
        const result = moving ? slice : copiedBeats(slice)
        editor.dispatch(editor.state.tr.replaceSelection(result).setMeta('paste', true).scrollIntoView())
        return true
      }
      const text = data.getData('text/plain')
      if (!text) return false
      let content: Fragment
      if (data.getData('vscode-editor-data')) {
        content = Fragment.fromArray(paragraphs(text))
      } else {
        if (data.getData('text/html') || !/(```|~~~|\$\$| {4}|\t)/.test(text)) return false
        const original = parse(text).content
        content = asProse(original)
        if (content === original) return false
      }
      editor.dispatch(editor.state.tr.replaceSelection(Slice.maxOpen(content)).scrollIntoView())
      return true
    },
  })
}

export function manuscript(view: EditorView, singleChapter = false, createChapter?: () => void) {
  const listeners = new AbortController()
  view.dom.spellcheck = false
  // Track the exact document so a later edit cannot replace an existing scene.
  let scene: { doc: typeof view.state.doc, pos: number } | undefined
  view.dom.addEventListener('keydown', event => {
    if (event.isComposing || formatShortcut(event, view) || event.metaKey || event.ctrlKey || event.altKey) return
    const { doc, selection, schema, tr } = view.state
    const { $from } = selection
    const previous = scene
    scene = undefined
    if (!selection.empty || $from.depth !== 1 || $from.parent.type !== schema.nodes.paragraph) return
    if (event.key === '-' && $from.parentOffset === 2 && $from.parent.textContent === '--') {
      event.preventDefault()
      event.stopImmediatePropagation()
      const pos = $from.before()
      tr.delete($from.start(), $from.end()).insert(pos, schema.nodes.hr.create())
      view.dispatch(tr.setSelection(TextSelection.create(tr.doc, pos + 2)).scrollIntoView())
      return
    }
    if (event.repeat || event.key !== 'Enter' || event.shiftKey || $from.parent.content.size) return
    const pos = $from.before()
    if (!pos) return
    const afterBreak = doc.resolve(pos).nodeBefore?.type === schema.nodes.hr
    const chapter = afterBreak && previous?.doc === doc && previous.pos === pos
    if (singleChapter && afterBreak) {
      event.preventDefault()
      event.stopImmediatePropagation()
      if (chapter) {
        // Remove only the provisional scene break from the second Enter.
        view.dispatch(tr.delete(pos - 1, pos))
        createChapter?.()
      }
      return
    }
    const start = chapter ? pos - 1 : pos
    const divider = dividerNode(view, chapter, start)
    event.preventDefault()
    event.stopImmediatePropagation()
    tr.replaceWith(start, pos, divider)
    tr.setSelection(TextSelection.create(tr.doc, start + divider.nodeSize + 1))
    view.dispatch(tr.scrollIntoView())
    if (!chapter) scene = { doc: view.state.doc, pos: start + divider.nodeSize }
  }, { capture: true, signal: listeners.signal })

  view.dom.addEventListener('beforeinput', event => {
    if (event.isComposing || event.inputType !== 'insertText' || !event.cancelable) return
    const { selection, tr } = view.state
    const { $from, from } = selection
    if (!selection.empty || $from.parent.type.name !== 'paragraph' ||
        $from.marks().some(mark => mark.type.name === 'code')) return
    const prefix = $from.parent.textBetween(Math.max(0, $from.parentOffset - 2), $from.parentOffset)
    const opening = !prefix || /[\s(“—]$/.test(prefix)
    let replacement = ''
    let back = 0
    if (event.data === '"') replacement = opening ? '“' : '”'
    if (event.data === "'") replacement = opening ? '‘' : '’'
    // Leave two leading hyphens available for a typed scene break.
    if (event.data === '-' && $from.parentOffset === 1 && prefix === '-') return
    if (event.data === '-' && prefix.endsWith('-')) {
      replacement = '—'
      back = 1
    }
    if (event.data === '.' && prefix === '..') {
      replacement = '…'
      back = 2
    }
    if (replacement) {
      event.preventDefault()
      view.dispatch(tr.insertText(replacement, from - back, from).scrollIntoView())
    }
  }, { signal: listeners.signal })
  return () => listeners.abort()
}
