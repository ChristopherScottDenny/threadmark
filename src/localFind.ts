import { $prose } from '@milkdown/kit/utils'
import { Plugin, PluginKey } from '@milkdown/kit/prose/state'
import { DecorationSet } from '@milkdown/kit/prose/view'
import type { Node } from '@milkdown/kit/prose/model'
import { scan } from './InlineLinks'

export const findKey = new PluginKey<DecorationSet>('localFind')
export const localFind = $prose(
  () =>
    new Plugin<DecorationSet>({
      key: findKey,
      state: {
        init: () => DecorationSet.empty,
        apply: (tr, previous) =>
          (tr.getMeta(findKey) as DecorationSet | undefined) ??
          (tr.docChanged ? DecorationSet.empty : previous),
      },
      props: { decorations: (state) => findKey.getState(state) },
      view: (view) => ({
        update(_, previous) {
          if (previous.doc !== view.state.doc) view.dom.dispatchEvent(new Event('find-document-change'))
        },
      }),
    }),
)

// Rendered text and ProseMirror positions use UTF-16 offsets, including across marks.
export function visibleBlock(node: Node, pos: number) {
  const raw = node.textBetween(0, node.content.size, '', '\n')
  const offsets: number[] = []
  let text = ''
  function append(from: number, to: number) {
    text += raw.slice(from, to).replace(/\n/g, ' ')
    for (let i = from; i < to; i++) offsets.push(pos + 1 + i)
  }
  let cursor = 0
  for (const link of scan(node)) {
    append(cursor, link.from)
    append(link.from + link.offset, link.from + link.offset + link.label.length)
    cursor = link.to
  }
  append(cursor, raw.length)
  return { text, offsets }
}

export function selectedProse(doc: Node, from: number, to: number) {
  if (from === to) return ''
  const parts: string[] = []
  doc.nodesBetween(from, to, (node, pos) => {
    if (!node.isTextblock) return true
    const { text, offsets } = visibleBlock(node, pos)
    const start = offsets.findIndex((n) => n >= from)
    if (start >= 0) parts.push(text.slice(start, offsets.filter((n) => n < to).length))
    return false
  })
  return parts.join(' ')
}

// Same one- or two-edit limit as vault search. Compare Unicode code points.
function within(a: string[], b: string[], budget: number, i = 0, j = 0): boolean {
  if (Math.abs(a.length - i - (b.length - j)) > budget) return false
  while (i < a.length && j < b.length && a[i] === b[j]) {
    i++
    j++
  }
  if (i === a.length || j === b.length) return true
  return (
    budget > 0 &&
    (within(a, b, budget - 1, i + 1, j + 1) ||
      within(a, b, budget - 1, i + 1, j) ||
      within(a, b, budget - 1, i, j + 1))
  )
}

export function findMatches(doc: Node, query: string, sensitive: boolean, whole: boolean, fuzzy: boolean) {
  const hits: { from: number; to: number }[] = []
  if (!query) return hits
  const escaped = query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const word = '[\\p{L}\\p{N}_]'
  const pattern = new RegExp(
    whole ? '(?<!' + word + ')' + escaped + '(?!' + word + ')' : escaped,
    sensitive ? 'gu' : 'giu',
  )
  const normalize = (s: string) => (sensitive ? s : s.toLowerCase())
  const target = Array.from(normalize(query))
  const size = query.match(/\S+/g)?.length ?? 0
  const cache = new Map<string, boolean>()
  doc.descendants((node, pos) => {
    if (!node.isTextblock) return true
    const { text, offsets } = visibleBlock(node, pos)
    const spans = new Map<number, number>()
    for (const m of text.matchAll(pattern)) spans.set(m.index, m.index + m[0].length)
    if (fuzzy && size && target.length >= 4 && target.length <= 80) {
      const words = [...text.matchAll(/[\p{L}\p{N}_]+/gu)]
      for (let i = 0; i + size <= words.length; i++) {
        const a = words[i].index
        const last = words[i + size - 1]
        const b = last.index + last[0].length
        if (spans.has(a)) continue
        if (b - a > 164) continue
        const candidate = normalize(text.slice(a, b))
        if (!cache.has(candidate))
          cache.set(candidate, within(target, Array.from(candidate), target.length >= 10 ? 2 : 1))
        if (cache.get(candidate)) spans.set(a, b)
      }
    }
    for (const [a, b] of spans) hits.push({ from: offsets[a], to: offsets[b - 1] + 1 })
    return false
  })
  return hits.sort((a, b) => a.from - b.from)
}
