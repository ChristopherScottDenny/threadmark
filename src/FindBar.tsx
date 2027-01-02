import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Decoration, DecorationSet, type EditorView } from '@milkdown/kit/prose/view'
import { findKey, findMatches, selectedProse } from './localFind'

export function FindBar({ view, launch, close }: { view: EditorView; launch: number; close: () => void }) {
  const input = useRef<HTMLInputElement>(null)
  const [doc, setDoc] = useState(view.state.doc)
  const [query, setQuery] = useState(() => {
    const { selection, doc } = view.state
    return selectedProse(doc, selection.from, selection.to)
  })
  const [sensitive, setSensitive] = useState(false)
  const [whole, setWhole] = useState(false)
  const [fuzzy, setFuzzy] = useState(false)
  const [index, setIndex] = useState(0)
  const hits = useMemo(
    () => findMatches(doc, query, sensitive, whole, fuzzy),
    [doc, query, sensitive, whole, fuzzy],
  )
  const current = Math.min(index, hits.length - 1)
  function step(delta: number) {
    if (hits.length) setIndex((current + delta + hits.length) % hits.length)
  }
  function exit() {
    close()
    view.focus()
  }
  useLayoutEffect(() => {
    const { selection, doc } = view.state
    const seed = selectedProse(doc, selection.from, selection.to)
    if (seed) {
      setQuery(seed)
      setIndex(0)
    }
    input.current?.focus({ preventScroll: true })
    input.current?.select()
  }, [view, launch])
  useLayoutEffect(() => {
    function update() {
      setDoc(view.state.doc)
    }
    view.dom.addEventListener('find-document-change', update)
    return () => {
      view.dom.removeEventListener('find-document-change', update)
      if (!view.isDestroyed)
        view.dispatch(view.state.tr.setMeta(findKey, DecorationSet.empty).setMeta('addToHistory', false))
    }
  }, [view])
  useLayoutEffect(() => {
    function escape(e: KeyboardEvent) {
      if (e.key !== 'Escape' || e.isComposing || document.querySelector('dialog[open]')) return
      if (e.target !== input.current && !view.dom.closest('main')?.contains(e.target as Node)) return
      e.preventDefault()
      e.stopPropagation()
      exit()
    }
    document.addEventListener('keydown', escape, true)
    return () => document.removeEventListener('keydown', escape, true)
  })
  useLayoutEffect(() => {
    if (view.isDestroyed || view.state.doc !== doc) return
    const marks = hits.map(({ from, to }, i) =>
      Decoration.inline(from, to, {
        class: i === current ? 'find-hit find-current' : 'find-hit',
      }),
    )
    view.dispatch(
      view.state.tr.setMeta(findKey, DecorationSet.create(doc, marks)).setMeta('addToHistory', false),
    )
    if (!view.hasFocus()) view.dom.querySelector('.find-current')?.scrollIntoView({ block: 'center' })
  }, [view, doc, hits, current])
  return (
    <div role="search" aria-label="Find in document" className="find-bar">
      <input
        ref={input}
        aria-label="Find text"
        placeholder="Find in document"
        value={query}
        autoComplete="off"
        autoCapitalize="off"
        spellCheck={false}
        onChange={(e) => {
          setQuery(e.target.value)
          setIndex(0)
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
            e.preventDefault()
            step(e.shiftKey ? -1 : 1)
          }
        }}
      />
      <span role="status">
        {!query ? '' : hits.length ? current + 1 + ' of ' + hits.length : 'No matches'}
      </span>
      {(
        [
          ['Match case', 'Aa', sensitive, setSensitive],
          ['Whole words', 'Whole', whole, setWhole],
          ['Fuzzy', 'Fuzzy', fuzzy, setFuzzy],
        ] as const
      ).map(([name, label, pressed, set]) => (
        <button
          key={name}
          aria-label={name}
          title={name}
          aria-pressed={pressed}
          onClick={() => {
            set(!pressed)
            setIndex(0)
            input.current?.focus()
          }}
        >
          {label}
        </button>
      ))}
      <button
        disabled={!hits.length}
        aria-label="Previous match"
        title="Previous match (Shift+Enter)"
        onClick={() => step(-1)}
      >
        ↑
      </button>
      <button
        disabled={!hits.length}
        aria-label="Next match"
        title="Next match (Enter)"
        onClick={() => step(1)}
      >
        ↓
      </button>
      <button aria-label="Close Find" title="Close Find (Esc)" onClick={exit}>
        ×
      </button>
    </div>
  )
}
