import { closeHistory } from '@milkdown/kit/prose/history'
import { $node, $prose, $remark } from '@milkdown/kit/utils'
import { Plugin, TextSelection } from '@milkdown/kit/prose/state'
import type { EditorView } from '@milkdown/kit/prose/view'

// CommonMark's HTML transformer wraps standalone comments in a paragraph.
const parseMarkers = $remark('parseBeats', () => () => tree => {
  for (const block of tree.children) {
    if (block.type !== 'paragraph' || block.children.length !== 1) continue
    const child = block.children[0]
    if (child.type !== 'html') continue
    const match = /^<!-- (beat|note|scene): (.+) -->$/.exec(child.value)
    if (match) Object.assign(block, { type: match[1] + '_marker', value: match[2] })
  }
})

type Kind = 'beat' | 'note' | 'scene'

function marker(kind: Kind) {
  const name = kind + '_marker'
  const attribute = 'data-' + kind
  return $node(name, () => ({
    group: 'block', atom: true, draggable: true, selectable: true,
    attrs: { value: {} },
    toDOM: node => {
      const el = document.createElement('div')
      const value: string = node.attrs.value
      el.setAttribute(attribute, value)
      if (kind === 'scene') {
        el.textContent = value
      } else {
        const content = document.createElement('span')
        content.textContent = value
        const toggle = document.createElement('button')
        toggle.type = 'button'
        const render = (expanded: boolean) => {
          toggle.ariaExpanded = String(expanded)
          toggle.ariaLabel = (expanded ? 'Minimize ' : 'Expand ') + kind + ' · ' + value
          toggle.title = expanded ? 'Move ' + kind + ' to margin' : value
          content.hidden = !expanded
        }
        // Keep the toggle separate from ProseMirror's click-to-edit handler.
        toggle.onmousedown = event => {
          event.preventDefault()
          event.stopPropagation()
        }
        toggle.onkeydown = event => {
          if (event.key === 'Enter' || event.key === ' ') event.stopPropagation()
        }
        toggle.onclick = event => {
          event.stopPropagation()
          render(toggle.ariaExpanded !== 'true')
        }
        el.append(toggle, content)
        render(true)
      }
      return el
    },
    parseDOM: [{ tag: 'div[' + attribute + ']', getAttrs: el => ({ value: el.getAttribute(attribute) }) }],
    parseMarkdown: {
      match: node => node.type === name,
      runner: (state, node, type) => { state.addNode(type, { value: node.value }) },
    },
    toMarkdown: {
      match: node => node.type.name === name,
      runner: (state, node) => { state.addNode('html', undefined, '<!-- ' + kind + ': ' + node.attrs.value + ' -->') },
    },
  }))
}

export function editBeat(view: EditorView, pos: number, value: string, end = pos, kind: Kind = 'beat') {
  const dialog = document.createElement('dialog')
  const beat = kind === 'beat'
  const titles = { beat: 'Story Beat', scene: 'Scene details', note: 'Editorial note' }
  dialog.setAttribute('aria-label', titles[kind])
  dialog.innerHTML = `<form method="dialog" class="beat-form">
    <h2>${titles[kind]}</h2>
    <label>${beat ? 'Label' : 'Text'} <input required autofocus></label>
    ${beat ? '<label>Note <input placeholder="Optional"></label>' : ''}
    <button>Save ${kind}</button>
  </form>`
  const [label, note] = dialog.querySelectorAll('input')
  const [name, ...rest] = value.split('|')
  label.value = beat ? name.trim() : value
  if (note) note.value = rest.join('|').trim()
  dialog.oninput = () => label.setCustomValidity('')
  dialog.onsubmit = event => {
    const text = label.value.trim() + (note?.value.trim() ? ' | ' + note.value.trim() : '')
    if (!label.value.trim() || (kind === 'beat' && label.value.includes('|')) || /--/.test(text)) {
      event.preventDefault()
      label.setCustomValidity(beat ? 'Enter a label without | and avoid double hyphens in either field.' :
        'Enter text without double hyphens.')
      label.reportValidity()
      return
    }
    if (view.isDestroyed) return
    const { tr, schema } = view.state
    if (value) tr.setNodeMarkup(pos, undefined, { value: text })
    else {
      tr.replaceWith(pos, end, [
        schema.nodes[kind + '_marker'].create({ value: text }), schema.nodes.paragraph.create(),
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

export function insertBeat(view: EditorView, kind: Kind = 'beat') {
  const { $from } = view.state.selection
  if (!$from.parent.isTextblock) return editBeat(view, view.state.selection.to, '', view.state.selection.to, kind)
  const empty = /^\s*(?:\/\w*)?$/.test($from.parent.textContent) && $from.parent.textContent.length === $from.parent.content.size
  editBeat(view, empty ? $from.before() : $from.after(), '', $from.after(), kind)
}

const clicks = $prose(() => new Plugin({
  props: {
    handleClickOn(view, _, node, pos) {
      if (!['beat_marker', 'scene_marker', 'note_marker'].includes(node.type.name)) return false
      editBeat(view, pos, node.attrs.value, pos, node.type.name.split('_')[0] as Kind)
      return true
    },
  },
}))

export const beats = [...parseMarkers, marker('beat'), marker('note'), marker('scene'), clicks]
