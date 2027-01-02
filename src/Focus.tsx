import { useEffect, type RefObject } from 'react'
import type { EditorHandle } from './EditorPane'
import type { EditorView } from '@milkdown/kit/prose/view'

export type HighlightMode = 'none' | 'sentence' | 'paragraph' | 'line'

function bounds(view: EditorView, mode: HighlightMode) {
  const { $head } = view.state.selection
  const start = $head.start(),
    end = $head.end()
  if (!$head.parent.inlineContent) return [start, end]
  if (mode === 'sentence') {
    // Preserve document offsets across marks, breaks and inline atoms.
    const text = $head.parent.textBetween(0, end - start, '', '\n')
    const segments = new Intl.Segmenter(undefined, { granularity: 'sentence' }).segment(text)
    const part = segments.containing(Math.min($head.parentOffset, text.length - 1))
    if (part) return [start + part.index, start + part.index + part.segment.length]
  }
  if (mode === 'line' && start < end) {
    const caret = view.coordsAtPos($head.pos)
    const middle = (caret.top + caret.bottom) / 2
    // Search each side separately so a wrap belongs to both adjacent rows.
    let left = start,
      right = $head.pos
    while (left < right) {
      const mid = Math.floor((left + right) / 2)
      if (view.coordsAtPos(mid, 1).bottom < middle) left = mid + 1
      else right = mid
    }
    const from = left
    right = end
    left = $head.pos
    while (left < right) {
      const mid = Math.ceil((left + right) / 2)
      if (view.coordsAtPos(mid, -1).top > middle) right = mid - 1
      else left = mid
    }
    return [from, left]
  }
  return [start, end]
}

export function Focus({
  editor,
  mode,
  change,
  exit,
}: {
  editor: RefObject<EditorHandle | null>
  mode: HighlightMode
  change: (mode: HighlightMode) => void
  exit: () => void
}) {
  useEffect(() => {
    function escape(event: KeyboardEvent) {
      if (event.key === 'Escape' && !event.isComposing && !document.querySelector('dialog[open]')) exit()
    }
    document.addEventListener('keydown', escape)
    return () => document.removeEventListener('keydown', escape)
  }, [exit])

  useEffect(() => {
    if (mode === 'none' || !CSS.highlights) return
    const target = editor.current?.view
    if (!target) return
    target.focus()
    let frame = 0
    function paint() {
      const view = editor.current?.view
      if (!view) return
      const [from, to] = bounds(view, mode)
      const first = view.domAtPos(from),
        last = view.domAtPos(to)
      const before = document.createRange()
      before.selectNodeContents(view.dom)
      const after = before.cloneRange()
      before.setEnd(first.node, first.offset)
      after.setStart(last.node, last.offset)
      CSS.highlights.set('unfocused', new Highlight(before, after))
    }
    function schedule() {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(paint)
    }
    schedule()
    document.addEventListener('selectionchange', schedule)
    document.addEventListener('input', schedule)
    window.addEventListener('resize', schedule)
    return () => {
      cancelAnimationFrame(frame)
      document.removeEventListener('selectionchange', schedule)
      document.removeEventListener('input', schedule)
      window.removeEventListener('resize', schedule)
      CSS.highlights.delete('unfocused')
    }
  }, [editor, mode])

  return (
    <div id="focus-controls">
      <label>
        Highlight{' '}
        <select
          value={mode}
          onChange={(event) => {
            change(event.target.value as HighlightMode)
            editor.current?.focus()
          }}
        >
          <option value="none">None</option>
          <option value="sentence">Sentence</option>
          <option value="paragraph">Paragraph</option>
          <option value="line">Line</option>
        </select>
      </label>
      <button onClick={exit}>Exit focus (Esc)</button>
    </div>
  )
}
