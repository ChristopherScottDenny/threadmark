import { useEffect, useLayoutEffect, useMemo, useState } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { computeDocDiff } from '@milkdown/kit/plugin/diff'
import { closeHistory } from '@milkdown/kit/prose/history'
import { DOMSerializer, type Node } from '@milkdown/kit/prose/model'
import { Decoration, DecorationSet } from '@milkdown/kit/prose/view'
import type { EditorHandle } from './EditorPane'
import type { Revision } from './types/vault'

type Props = { initialRevision: string; editor: EditorHandle; index: number; close: () => void }

export function DiffReview({ initialRevision, editor, index, close }: Props) {
  const [versions, setVersions] = useState<Revision[]>([])
  const [revision, setRevision] = useState('')
  const [original, setOriginal] = useState<Node>()
  const [error, setError] = useState('')
  const [position, setPosition] = useState(0)
  const [choices, setChoices] = useState<Record<number, 'Keep' | 'Revert'>>({})
  const { view } = editor
  const [edited] = useState(view.state.doc)
  const changes = useMemo(
    () =>
      original
        ? computeDocDiff(original, edited, {
            ignoreAttrs: { heading: ['id'], bullet_list: ['marker'], ordered_list: ['delimiter'] },
          })
        : [],
    [original, edited],
  )
  const count = changes.length
  const reverts = Object.values(choices).filter((value) => value === 'Revert').length

  useEffect(() => {
    let active = true
    invoke<Revision[]>('file_history', { index })
      .then((items) => {
        if (!active) return
        setVersions(items)
        if (items.length) setRevision(items.find((item) => item.id === initialRevision)?.id ?? items[0].id)
        else setError('No Git history for this file.')
      })
      .catch((reason) => {
        if (active) setError(String(reason))
      })
    return () => {
      active = false
    }
  }, [index, initialRevision])

  useEffect(() => {
    if (!revision) return
    let active = true
    invoke<string>('revision_body', { index, revision })
      .then((body) => {
        if (active) setOriginal(editor.parse(body))
      })
      .catch((reason) => {
        if (active) setError(String(reason))
      })
    return () => {
      active = false
    }
  }, [revision, index, editor])

  useEffect(() => {
    function escape(event: KeyboardEvent) {
      if (event.key === 'Escape') close()
    }
    window.addEventListener('keydown', escape)
    return () => window.removeEventListener('keydown', escape)
  }, [close])

  // Only decorations change during review. The working document stays intact.
  useLayoutEffect(() => {
    if (!original || !changes.length) return
    const serializer = DOMSerializer.fromSchema(edited.type.schema)
    const decorations: Decoration[] = []
    changes.forEach(({ fromA, toA, fromB, toB }, i) => {
      const selected = i === position ? ' current-change' : ''
      const marker = document.createElement('span')
      marker.className = 'review-old' + selected
      if (toA > fromA) {
        const slice = original.slice(fromA, toA)
        marker.append(serializer.serializeFragment(slice.content))
        if (!marker.hasChildNodes()) marker.textContent = '¶'
      }
      decorations.push(Decoration.widget(fromB, marker, { side: -1 }))
      if (fromB === toB) return
      const attrs = { class: 'review-new' + selected }
      edited.nodesBetween(fromB, toB, (node, pos) => {
        const end = pos + node.nodeSize
        if (node.isText) {
          decorations.push(Decoration.inline(Math.max(pos, fromB), Math.min(end, toB), attrs))
        } else if (node.isAtom || (node.isBlock && (pos >= fromB || end <= toB))) {
          decorations.push(Decoration.node(pos, end, attrs))
          return false
        }
        return true
      })
    })
    const previous = view.props.decorations
    const marks = DecorationSet.create(edited, decorations)
    view.setProps({ decorations: () => marks })
    view.dom.querySelector('.current-change')?.scrollIntoView({ block: 'center' })
    return () => view.setProps({ decorations: previous })
  }, [view, original, edited, changes, position])

  function decide(choice: 'Keep' | 'Revert') {
    const next = { ...choices, [position]: choice }
    setChoices(next)
    for (let step = 1; step < count; step++) {
      const candidate = (position + step) % count
      if (!next[candidate]) {
        setPosition(candidate)
        break
      }
    }
  }

  function apply() {
    if (!original || !reverts) return close()
    if (!view.state.doc.eq(edited)) return setError('Document changed. Close and restart review.')
    try {
      const tr = closeHistory(view.state.tr)
      // Work backwards so earlier document positions remain valid.
      for (let i = count - 1; i >= 0; i--) {
        if (choices[i] !== 'Revert') continue
        const { fromA, toA, fromB, toB } = changes[i]
        tr.replace(fromB, toB, original.slice(fromA, toA))
      }
      view.dispatch(tr)
      close()
    } catch (reason) {
      setError(String(reason))
    }
  }

  return (
    <header id="review" aria-label="Review changes">
      {versions.length > 0 && (
        <select
          aria-label="Git revision"
          value={revision}
          onChange={(event) => {
            if (reverts && !window.confirm('Discard pending reverts and switch revision?')) return
            setOriginal(undefined)
            setError('')
            setChoices({})
            setPosition(0)
            setRevision(event.target.value)
          }}
        >
          {versions.map((item) => (
            <option key={item.id} value={item.id}>
              {item.id.slice(0, 7)} · {item.summary}
            </option>
          ))}
        </select>
      )}
      <span role="status">
        {error ||
          (!original
            ? 'Loading history…'
            : !count
              ? 'No changes'
              : `Change ${position + 1} of ${count}${choices[position] ? ' · ' + choices[position] : ''}`)}
      </span>
      {!!count && (
        <>
          <button onClick={() => setPosition((position + count - 1) % count)}>Previous</button>
          <button onClick={() => setPosition((position + 1) % count)}>Next</button>
          <button aria-pressed={choices[position] === 'Keep'} onClick={() => decide('Keep')}>
            Keep
          </button>
          <button aria-pressed={choices[position] === 'Revert'} onClick={() => decide('Revert')}>
            Revert
          </button>
          <button onClick={apply}>
            {reverts ? `Apply ${reverts} revert${reverts === 1 ? '' : 's'}` : 'Done'}
          </button>
        </>
      )}
      <button autoFocus onClick={close}>
        {reverts ? 'Cancel' : 'Close'}
      </button>
    </header>
  )
}
