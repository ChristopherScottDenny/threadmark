import { useEffect, useState } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { isMap, parseDocument } from 'yaml'
import { Modal } from './Modal'
import type { Book } from './types/book'

const general = [
  'title',
  'subtitle',
  'author',
  'language',
  'genre',
  'series',
  'series_number',
  'synopsis',
] as const
const goals = ['words', 'reading_time_seconds', 'wpm'] as const

function patch(book: Book, values: Book) {
  if (book.source !== null && [...general, ...goals].every((key) => book[key] === values[key]))
    return book.source
  const doc = parseDocument(book.source?.trim() ? book.source : '{}', { intAsBigInt: true })
  if (doc.errors.length) throw doc.errors[0]
  if (!isMap(doc.contents)) throw Error('Expected a mapping in book.yaml.')
  if (!book.source?.trim()) doc.contents.flow = false
  for (const field of [...general, ...goals]) {
    if (values[field] === book[field]) continue
    const path = goals.some((key) => key === field) ? ['writing_goals', field] : [field]
    if (values[field] === null) {
      if (doc.hasIn(path)) doc.deleteIn(path)
    } else doc.setIn(path, values[field])
  }
  const group = doc.get('writing_goals')
  if (isMap(group) && !group.items.length && goals.some((key) => book[key] !== values[key]))
    doc.delete('writing_goals')
  return doc.toString({ lineWidth: 0 })
}

function duration(seconds: number) {
  return [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
}

interface Props {
  name: string
  words: number
  close: () => void
  saved: (wpm: number) => void
}

export function BookProperties({ name, words, close, saved }: Props) {
  const [book, setBook] = useState<Book>()
  const [draft, setDraft] = useState<Record<string, string>>({})
  const [targets, setTargets] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    let active = true
    invoke<Book>('load_book')
      .then((data) => {
        if (!active) return
        const fields: Record<string, string> = {}
        for (const key of [...general, 'words', 'wpm'] as const) fields[key] = String(data[key] ?? '')
        const [hours, minutes, seconds] = duration(data.reading_time_seconds ?? 0)
        setDraft({
          ...fields,
          hours: String(hours || ''),
          minutes: String(minutes || ''),
          seconds: String(seconds || ''),
        })
        setBook(data)
      })
      .catch((reason) => {
        if (active) setError(String(reason))
      })
    return () => {
      active = false
    }
  }, [])

  const number = (key: string) => Number(draft[key] || 0)
  const time = number('hours') * 3600 + number('minutes') * 60 + number('seconds')
  const target = number('words')
  const speed = draft.wpm ? number('wpm') : 240
  const estimate = Math.round((words * 60) / speed)
  const errors: Record<string, string> = {}
  for (const key of ['series_number', 'words', 'hours', 'minutes', 'seconds']) {
    if (!draft[key]) continue
    const min = ['series_number', 'words'].includes(key) ? 1 : 0
    if (!/^\d+$/.test(draft[key]) || !Number.isSafeInteger(number(key)) || number(key) < min)
      errors[key] = min ? 'Enter a positive whole number.' : 'Enter a nonnegative whole number.'
    else if (['minutes', 'seconds'].includes(key) && number(key) >= 60) errors[key] = 'Enter 0–59.'
  }
  if ((draft.hours || draft.minutes || draft.seconds) && (!Number.isSafeInteger(time) || time <= 0))
    errors.hours = 'Enter a positive duration or clear all three fields.'
  if (!Number.isFinite(speed) || speed <= 0 || !Number.isSafeInteger(estimate))
    errors.wpm = 'Enter a positive reading speed.'

  async function save() {
    if (!book || busy || Object.keys(errors).length) return
    setBusy(true)
    setError('')
    try {
      const values = {
        ...book,
        words: target || null,
        wpm: draft.wpm ? speed : null,
        reading_time_seconds: time || null,
        series_number: number('series_number') || null,
      }
      for (const key of general) {
        if (key !== 'series_number' && draft[key] !== (book[key] ?? ''))
          values[key] = draft[key].trim() || null
      }
      saved(await invoke<number>('save_book', { expected: book.source, source: patch(book, values) }))
    } catch (reason) {
      setError(String(reason))
      setBusy(false)
    }
  }

  function field(key: string, label: string, placeholder = '', options?: string[]) {
    const props = {
      value: draft[key],
      placeholder,
      'aria-invalid': !!errors[key],
      onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
        setDraft((previous) => ({ ...previous, [key]: event.target.value })),
    }
    return (
      <label>
        {label}
        {key === 'synopsis' ? (
          <textarea {...props} rows={4} />
        ) : (
          <input {...props} list={options ? 'book-' + key : undefined} />
        )}
        {options && (
          <datalist id={'book-' + key}>
            {options.map((option) => (
              <option key={option} value={option} />
            ))}
          </datalist>
        )}
        {errors[key] && <small role="alert">{errors[key]}</small>}
      </label>
    )
  }

  return (
    <Modal
      id="book-properties"
      aria-label="Book Properties"
      onCancel={(event) => {
        event.preventDefault()
        if (!busy) close()
      }}
    >
      <h2>Book Properties</h2>
      {book ? (
        <fieldset disabled={busy}>
          <div className="book-tabs">
            <button aria-pressed={!targets} onClick={() => setTargets(false)}>
              General{errors.series_number && ' •'}
            </button>
            <button aria-pressed={targets} onClick={() => setTargets(true)}>
              Writing Goals{Object.keys(errors).some((k) => k !== 'series_number') && ' •'}
            </button>
          </div>
          {targets ? (
            <>
              {field('words', 'Target word count')}
              <strong>Target reading time</strong>
              <div className="book-row">
                {field('hours', 'Hours')}
                {field('minutes', 'Minutes')}
                {field('seconds', 'Seconds')}
              </div>
              {field('wpm', 'Words per minute', '240')}
              <section>
                <strong>Current manuscript</strong>
                <p>
                  {words.toLocaleString()} words
                  {target > 0 && !errors.words && (
                    <>
                      {' '}
                      · {Math.round((words * 100) / target)}% of goal
                      <progress value={words} max={target} />
                      {Math.abs(target - words).toLocaleString()} words{' '}
                      {words > target ? 'over goal' : 'remaining'}
                    </>
                  )}
                </p>
                {!errors.wpm && (
                  <>
                    Estimated reading time ·{' '}
                    {duration(estimate)
                      .map((n, i) => n + ['h', 'm', 's'][i])
                      .join(' ')}
                  </>
                )}
              </section>
            </>
          ) : (
            <>
              {field('title', 'Title', name)}
              {field('subtitle', 'Subtitle')}
              {field('author', 'Author')}
              <div className="book-row">
                {field('language', 'Language', navigator.language, [
                  ...new Set([
                    navigator.language,
                    'en-US',
                    'en-GB',
                    'fr',
                    'de',
                    'es',
                    'it',
                    'pt',
                    'ja',
                    'zh',
                  ]),
                ])}
                {field('genre', 'Genre', '', [
                  'Fantasy',
                  'Historical fiction',
                  'Mystery',
                  'Romance',
                  'Science fiction',
                  'Thriller',
                ])}
              </div>
              <div className="book-row">
                {field('series', 'Series')}
                {field('series_number', 'Book number')}
              </div>
              {field('synopsis', 'Synopsis')}
            </>
          )}
        </fieldset>
      ) : (
        !error && <p>Loading…</p>
      )}
      {error && <p role="alert">{error}</p>}
      <div className="book-actions">
        <small>book.yaml</small>
        <button disabled={busy} onClick={close}>
          Cancel
        </button>
        <button disabled={!book || busy || !!Object.keys(errors).length} onClick={save}>
          Save
        </button>
      </div>
    </Modal>
  )
}
