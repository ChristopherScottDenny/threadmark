import { closeHistory } from '@milkdown/kit/prose/history'
import { Mark, type Node } from '@milkdown/kit/prose/model'
import { TextSelection } from '@milkdown/kit/prose/state'
import { Decoration, type EditorView } from '@milkdown/kit/prose/view'
import type { ParagraphMention, VaultFile } from './types/vault'

export type Highlights = WeakMap<Node, ParagraphMention[]>
export type EntityTarget = {
  hit: Pick<ParagraphMention, 'text' | 'candidates'>
  from: number
  to: number
  doc: Node
  view: EditorView
}

export function sheetName(file: VaultFile) {
  return file.navigation.title || file.path.split('/').pop()!.replace(/\.md$/i, '').replace(/[-_]/g, ' ')
}

const unsafe = /[[\]|#\r\n]/

// Live offsets use the same UTF-16 units as ProseMirror text positions.
// Exclude Markdown syntax, including incomplete wikilinks while the writer types.
export function proseMentions(block: Node, text: string, hits: ParagraphMention[]) {
  if (!hits.length) return []
  const links = [...text.matchAll(/\[\[[^\n]*?(?:\]\]|$)/gm)]
  return hits.filter(({ start, end, text: label, name }) => {
    if (
      start < 0 ||
      end <= start ||
      end > text.length ||
      text.slice(start, end) !== label ||
      unsafe.test(label) ||
      unsafe.test(name) ||
      text[start - 1] === '\\' ||
      text[start - 1] === '!'
    )
      return false
    if (links.some((link) => start < link.index + link[0].length && end > link.index)) return false
    // A wikilink is serialized as one text run. Never flatten mixed styles.
    const marks = block.resolve(start).nodeAfter?.marks ?? []
    let prose = true
    block.nodesBetween(start, end, (node) => {
      if (
        !node.isText ||
        !Mark.sameSet(marks, node.marks) ||
        node.marks.some(
          (mark) => mark.type.spec.code || ['inlineCode', 'inline_code', 'link'].includes(mark.type.name),
        )
      )
        prose = false
    })
    return prose
  })
}

export function highlight(hit: ParagraphMention, from: number, to: number, focused: boolean) {
  const kind = hit.known ? hit.kind : 'discovery'
  const label = hit.candidates?.length
    ? 'Multiple matches'
    : !hit.known
      ? 'New discovery'
      : kind === 'person'
        ? 'Character'
        : kind === 'place'
          ? 'Place'
          : kind
  const action = hit.candidates?.length ? 'Choose a sheet' : hit.known ? 'Link' : 'Link or create a sheet'
  const shortcut = /Mac/.test(navigator.platform) ? '⌘.' : 'Ctrl+.'
  return Decoration.inline(from, to, {
    'data-mention': String(from),
    class: 'entity-mention entity-' + kind,
    title: focused ? '' : label + ' · ' + hit.name + '\n' + action + ' (' + shortcut + ')',
  })
}

export function insertEntityLink(target: EntityTarget, name: string) {
  return insertEntityLinks([target], name)
}

// Targets are in document order. Replace backwards so earlier offsets stay valid.
export function insertEntityLinks(targets: EntityTarget[], name: string) {
  if (!targets.length || !name.trim() || unsafe.test(name)) return false
  const { view, doc } = targets[0]
  if (view.isDestroyed || view.state.doc !== doc) return false
  const tr = closeHistory(view.state.tr)
  let cursor = 0
  for (const { from, to, hit } of [...targets].reverse()) {
    const source = '[[' + name + (name === hit.text ? '' : '|' + hit.text) + ']]'
    tr.replaceWith(from, to, doc.type.schema.text(source, doc.resolve(from).nodeAfter?.marks))
    cursor = from + source.length
  }
  tr.setSelection(TextSelection.create(tr.doc, cursor))
  view.dispatch(tr.scrollIntoView())
  view.focus()
  return true
}
