import { useMemo, useState } from 'react'
import { isMap, parseDocument, type Document } from 'yaml'

export function useFrontmatter(source: string | null | undefined, draft: Document | null) {
  const original = useMemo(() => {
    const parsed: Document = parseDocument(source ?? '', { intAsBigInt: true })
    if (!parsed.contents) parsed.contents = parsed.createNode({})
    return parsed
  }, [source])
  return draft ?? original
}

export function canEdit(doc: Document, chapter: boolean) {
  const goals = doc.get('writing_goals', true)
  return (
    !doc.errors.length &&
    !doc.warnings.length &&
    isMap(doc.contents) &&
    (!chapter || !doc.has('writing_goals') || isMap(goals))
  )
}

interface Props {
  doc: Document
  wpm: number
  update: (value: Document) => void
  id?: string
}

export function WritingGoal({ doc, wpm, update, id }: Props) {
  const [emptyUnit, setEmptyUnit] = useState('words')
  const unit = doc.hasIn(['writing_goals', 'words'])
    ? 'words'
    : doc.hasIn(['writing_goals', 'reading_time_seconds'])
      ? 'reading_time_seconds'
      : emptyUnit
  const value = doc.getIn(['writing_goals', unit])

  function change(key: string, target?: bigint) {
    const next = doc.clone()
    const goals = next.get('writing_goals', true)
    if (isMap(goals)) {
      goals.delete(key === 'words' ? 'reading_time_seconds' : 'words')
      if (target === undefined) {
        goals.delete(key)
        if (!goals.items.length) next.delete('writing_goals')
      }
    }
    if (target !== undefined) next.setIn(['writing_goals', key], target)
    update(next)
  }

  function switchUnit(next: string) {
    setEmptyUnit(next)
    if (value == null) return
    const converted = Number(value) * (next === 'words' ? wpm / 60 : 60 / wpm)
    if (Number.isFinite(converted)) change(next, BigInt(Math.max(1, Math.round(converted))))
  }

  return (
    <>
      <label>
        Goal type
        <select value={unit} onChange={(e) => switchUnit(e.target.value)}>
          <option value="words">Words</option>
          <option value="reading_time_seconds">Reading time</option>
        </select>
      </label>
      <label>
        {unit === 'words' ? 'Word target' : 'Reading time (seconds)'}
        <input
          id={id}
          type="number"
          min="1"
          value={String(value ?? '')}
          onChange={(e) => {
            const text = e.target.value
            if (!text) change(unit)
            else if (/^\d+$/.test(text) && BigInt(text) > 0n) change(unit, BigInt(text))
          }}
        />
      </label>
    </>
  )
}
