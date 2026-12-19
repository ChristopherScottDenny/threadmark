import { closeHistory } from '@milkdown/kit/prose/history'
import { $node, $prose, $remark } from '@milkdown/kit/utils'
import { Plugin, TextSelection } from '@milkdown/kit/prose/state'
import type { EditorView } from '@milkdown/kit/prose/view'

// CommonMark's HTML transformer wraps standalone comments in a paragraph.
const parseBeats = $remark('parseBeats', () => () => tree => {
  for (const block of tree.children) {
    if (block.type !== 'paragraph' || block.children.length !== 1) continue
    const child = block.children[0]
    if (child.type !== 'html') continue
    const match = /^<!-- beat: (.+) -->$/.exec(child.value)
    if (match) Object.assign(block, { type: 'beat_marker', value: match[1] })
  }
})

const marker = $node('beat_marker', () => ({
  group: 'block', atom: true, draggable: true, selectable: true,
  attrs: { value: {} },
  toDOM: node => ['div', { 'data-beat': node.attrs.value }, node.attrs.value],
  parseDOM: [{ tag: 'div[data-beat]', getAttrs: el => ({ value: el.dataset.beat }) }],
  parseMarkdown: {
    match: node => node.type === 'beat_marker',
    runner: (state, node, type) => { state.addNode(type, { value: node.value }) },
  },
  toMarkdown: {
    match: node => node.type.name === 'beat_marker',
    runner: (state, node) => { state.addNode('html', undefined, '<!-- beat: ' + node.attrs.value + ' -->') },
  },
}))

export function editBeat(view: EditorView, pos: number, value: string, end = pos) {
  const dialog = document.createElement('dialog')
  dialog.innerHTML = `<form method="dialog" class="beat-form">
    <h2>Story Beat</h2>
    <label>Label <input required autofocus></label>
    <label>Note <input placeholder="Optional"></label>
    <button>Save beat</button>
  </form>`
  const [label, note] = dialog.querySelectorAll('input')
  const [name, ...rest] = value.split('|')
  label.value = name.trim()
  note.value = rest.join('|').trim()
  dialog.oninput = () => label.setCustomValidity('')
  dialog.onsubmit = event => {
    const text = label.value.trim() + (note.value.trim() ? ' | ' + note.value.trim() : '')
    if (!label.value.trim() || label.value.includes('|') || /--/.test(text)) {
      event.preventDefault()
      label.setCustomValidity('Enter a label without | and avoid double hyphens in either field.')
      label.reportValidity()
      return
    }
    const { tr, schema } = view.state
    if (value) tr.setNodeMarkup(pos, undefined, { value: text })
    else {
      tr.replaceWith(pos, end, [
        schema.nodes.beat_marker.create({ value: text }), schema.nodes.paragraph.create(),
      ])
      tr.setSelection(TextSelection.create(tr.doc, pos + 2))
    }
    view.dispatch(closeHistory(tr).scrollIntoView())
  }
  dialog.onclose = () => {
    dialog.remove()
    if (!view.isDestroyed) view.focus()
  }
  document.body.append(dialog)
  dialog.showModal()
  label.select()
}

export function insertBeat(view: EditorView) {
  const { $from } = view.state.selection
  if (!$from.parent.isTextblock) return editBeat(view, view.state.selection.to, '')
  const empty = /^\s*(?:\/\w*)?$/.test($from.parent.textContent) && $from.parent.textContent.length === $from.parent.content.size
  editBeat(view, empty ? $from.before() : $from.after(), '', $from.after())
}

const clicks = $prose(() => new Plugin({
  props: {
    handleClickOn(view, _, node, pos) {
      if (node.type.name !== 'beat_marker') return false
      editBeat(view, pos, node.attrs.value)
      return true
    },
  },
}))

export const beats = [...parseBeats, marker, clicks]
