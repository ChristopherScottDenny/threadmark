import { markdownSourceKey } from '@milkdown/kit/core'
import type { EditorState } from '@milkdown/kit/prose/state'
import type { Node } from '@milkdown/kit/prose/model'

// Milkdown validates the whole chapter when reusing source. For independent
// prose blocks, validate only the replacement and preserve the surrounding bytes.
export function editedProse(
  state: EditorState,
  serialize: (node: Node) => string,
  parse: (text: string) => Node,
) {
  const source = markdownSourceKey.getState(state)?.current
  const { doc } = state
  if (!source?.blocks || source.detached.length || doc.childCount !== source.doc.childCount) return
  const { blocks, source: text } = source
  let cursor = 0
  let result = ''
  for (let i = 0; i < doc.childCount; i++) {
    const block = doc.child(i)
    const before = source.doc.child(i)
    if (block === before) continue
    // Milkdown assigns heading IDs on the first edit. They never appear in Markdown.
    if (
      block.type.name === 'heading' &&
      before.type === block.type &&
      block.attrs.level === before.attrs.level &&
      block.content.eq(before.content)
    )
      continue
    const place = blocks[i]
    if (!place || !block.sameMarkup(before) || block.type.name !== 'paragraph') return
    const { from, to } = place
    if (from && !/\r?\n\r?\n$/.test(text.slice(Math.max(0, from - 4), from))) return
    if (to < text.length && !/^\r?\n(?:\r?\n|$)/.test(text.slice(to, to + 4))) return
    const single = doc.type.create(null, block)
    const replacement = serialize(single).replace(/\n$/, '')
    if (!replacement || /[\r\n]/.test(replacement) || !parse(replacement).eq(single)) return
    result += text.slice(cursor, from) + replacement
    cursor = to
  }
  return result + text.slice(cursor)
}
