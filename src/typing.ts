import { $inputRule, $prose } from '@milkdown/kit/utils'
import { InputRule } from '@milkdown/kit/prose/inputrules'
import { Plugin, PluginKey } from '@milkdown/kit/prose/state'
import { Decoration, DecorationSet } from '@milkdown/kit/prose/view'
import type { Node } from '@milkdown/kit/prose/model'
import { devicePreferences, subscribeDevice } from './devicePreferences'

export const punctuation = $inputRule(
  () =>
    new InputRule(/(--|\.\.\.|["'])$/, (state, match, start, end) => {
      const { quotes, dash, ellipsis } = devicePreferences()
      const token = match[0]
      const at = state.doc.resolve(start)
      if (
        at.parent.type.spec.code ||
        at.marks().some((mark) => mark.type.spec.code || mark.type.name === 'link')
      )
        return null
      const before = at.parent.textBetween(0, at.parentOffset)
      if (
        before.lastIndexOf('[[') > before.lastIndexOf(']]') ||
        before.lastIndexOf('<!--') > before.lastIndexOf('-->')
      )
        return null
      const opening = /(?:^|[\s([{—])$/.test(before)
      let replacement
      if (token === '--' && dash && before.trim() && !before.endsWith('<!')) replacement = '—'
      if (token === '...' && ellipsis) replacement = '…'
      if (token === '"' && quotes) replacement = opening ? '“' : '”'
      if (token === "'" && quotes) replacement = opening ? '‘' : '’'
      if (!replacement) return null
      if (token.length === 1 && !state.selection.empty) return state.tr.insertText(replacement)
      return state.tr.insertText(replacement, start, end)
    }),
)

const key = new PluginKey<DecorationSet>('formattingMarks')
function marks(doc: Node) {
  if (!devicePreferences().marks) return DecorationSet.empty
  const items: Decoration[] = []
  doc.descendants((node, pos) => {
    if (node.type.spec.code) return false
    if (node.type.name === 'paragraph')
      items.push(Decoration.node(pos, pos + node.nodeSize, { class: 'show-paragraph' }))
    if (node.isText && node.text) {
      for (const space of node.text.matchAll(/ /g)) {
        const from = pos + space.index
        items.push(Decoration.inline(from, from + 1, { class: 'show-space' }))
      }
    }
    return true
  })
  return DecorationSet.create(doc, items)
}
export const formattingMarks = $prose(
  () =>
    new Plugin<DecorationSet>({
      key,
      state: {
        init: (_, state) => marks(state.doc),
        apply: (tr, previous) => (tr.docChanged || tr.getMeta(key) ? marks(tr.doc) : previous),
      },
      props: { decorations: (state) => key.getState(state) },
      view(view) {
        let enabled = devicePreferences().marks
        const destroy = subscribeDevice(() => {
          if (enabled === devicePreferences().marks) return
          enabled = !enabled
          view.dispatch(view.state.tr.setMeta(key, true).setMeta('addToHistory', false))
        })
        return { destroy }
      },
    }),
)
