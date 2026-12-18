import { closeHistory, undo, redo } from '@milkdown/kit/prose/history'
import { setBlockType, toggleMark } from '@milkdown/kit/prose/commands'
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
    if (key === 'z') action = event.shiftKey ? 'redo' : 'undo'
    else if (!event.shiftKey) action = new Map([['b','bold'], ['i','italic'], ['e','code']]).get(key)
  }
  if (!action) return false
  event.preventDefault()
  event.stopImmediatePropagation()
  runFormat(action, view)
  return true
}

export function manuscript(view: EditorView, singleChapter = false, createChapter?: () => void) {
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
    if (singleChapter && event.key === '-' && $from.parentOffset === 2 && $from.parent.textContent === '--') {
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
  }, true)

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
    if (singleChapter && event.data === '-' && $from.parentOffset === 1 && prefix === '-') return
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
  })
}
