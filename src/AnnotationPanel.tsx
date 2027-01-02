import { invoke } from '@tauri-apps/api/core'
import { readThread, type Threads } from './plotting'
import { useMemo, useState, type RefObject } from 'react'
import { closeHistory } from '@milkdown/kit/prose/history'
import { NodeSelection } from '@milkdown/kit/prose/state'
import { caption, statuses, writeAnnotation, type AnnotationKind, type Marker } from './annotations'
import { editBeat, insertBeat } from './beats'
import type { EditorHandle } from './EditorPane'
import type { VaultFile } from './types/vault'
import { nameKey, sheetNames } from './storySheets'

interface Props {
  markers: Marker[]
  editor: RefObject<EditorHandle | null>
  path: string
  files: VaultFile[]
  open: (file: VaultFile) => void
  summary?: boolean
}

export function Annotations({ markers, editor, files, open, summary }: Props) {
  const [issue, setIssue] = useState('')
  const [filter, setFilter] = useState('all')
  const [query, setQuery] = useState('')
  const sheets = useMemo(
    () =>
      summary
        ? []
        : files
            .filter((file) => file.path.startsWith('StoryBible/'))
            .map((file) => ({ file, names: sheetNames(file).map(nameKey) })),
    [files, summary],
  )

  async function access(marker: Marker, action: 'jump' | 'edit' | 'remove' | 'status', status?: string) {
    const { pos, kind, value, fields } = marker
    const view = editor.current?.view
    const node = view?.state.doc.nodeAt(pos)
    if (!view || node?.type.name !== kind + '_marker' || node.attrs.value !== value) return
    const { tr, doc } = view.state
    if (action === 'edit') return editBeat(view, pos, value, pos, kind)
    if (action === 'status' && status) {
      const id = kind === 'beat' && !fields.id ? crypto.randomUUID() : fields.id
      const next = writeAnnotation(kind, value, { ...fields, status, id })
      view.dispatch(closeHistory(tr).setNodeMarkup(pos, undefined, { value: next }))
      return
    }
    if (action === 'remove') {
      setIssue('')
      if (kind === 'beat' && fields.id) {
        const id = fields.id
        try {
          const threads = await invoke<Threads>('plot_files')
          const linked = Object.values(threads ?? {})
            .map(readThread)
            .filter((t) => t.beats.some((b) => b.id === id))
          if (linked.length)
            return setIssue(
              'Unlink this beat from ' + linked.map((t) => t.title).join(', ') + ' in Story Timeline first.',
            )
        } catch (error) {
          return setIssue('Could not check plot links. ' + String(error))
        }
        if (view.isDestroyed || editor.current?.view !== view || view.state.doc !== doc) return
      }
      closeHistory(tr).delete(pos, pos + 1)
    } else tr.setSelection(NodeSelection.create(doc, pos))
    view.dispatch(tr.scrollIntoView())
    view.focus()
  }

  function links({ fields }: Marker) {
    const text = [fields.label, fields.details, ...fields.characters, fields.location].join('\n')
    const names = new Set(
      Array.from(text.matchAll(/\[\[([^[\]\n]+)\]\]/g), (m) => m[1].split(/[|#]/)[0].trim()),
    )
    return Array.from(names, (name) => {
      const targets = sheets.filter((sheet) => sheet.names.includes(nameKey(name)))
      return targets.map(({ file }) => (
        <button key={file.path} title={file.path} onClick={() => open(file)}>
          {targets.length === 1 ? name : file.path}
        </button>
      ))
    })
  }

  function group(kind: AnnotationKind) {
    const all = markers.filter((item) => item.kind === kind)
    const search = nameKey(query)
    const visible = all
      .map((marker, i) => ({ marker, number: i + 1 }))
      .filter(
        ({ marker: { fields } }) =>
          (filter === 'all' || filter === kind || filter === fields.status) &&
          (!search || nameKey(Object.values(fields).flat().join(' ')).includes(search)),
      )
    const done = all.filter(({ fields }) => ['written', 'revised', 'resolved'].includes(fields.status)).length
    const total = all.filter(({ fields }) => fields.status !== 'dropped').length
    const add = (
      <button
        className="beat-add"
        onClick={() => {
          if (editor.current) insertBeat(editor.current.view, kind)
        }}
      >
        Add {kind}
      </button>
    )
    const list = (
      <ol>
        {visible.map(({ marker, number }) => {
          const { pos, fields } = marker
          const { label, details, status, priority, tags } = fields
          return (
            <li key={pos}>
              <button className="beat-jump" title={details || label} onClick={() => access(marker, 'jump')}>
                <span aria-hidden="true">{number}</span>
                <span>
                  {label}
                  {details && <small>{details}</small>}
                </span>
              </button>
              <button
                aria-label={`Edit ${kind} ${label}`}
                title={`Edit ${kind}`}
                onClick={() => access(marker, 'edit')}
              >
                <svg
                  width="15"
                  height="15"
                  viewBox="0 0 20 20"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.6"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="m3 13 11-11 4 4L7 17l-5 1z M11 5l4 4" />
                </svg>
              </button>
              <button
                aria-label={`Remove ${kind} ${label}`}
                title={`Remove ${kind}`}
                onClick={() => access(marker, 'remove')}
              >
                ×
              </button>
              {!summary && (
                <div className="annotation-meta">
                  <select
                    aria-label={`Status for ${label}`}
                    value={status}
                    onChange={(e) => access(marker, 'status', e.target.value)}
                  >
                    {Array.from(new Set([...statuses[kind], status]), (choice) => (
                      <option key={choice} value={choice}>
                        {caption(choice)}
                      </option>
                    ))}
                  </select>
                  {priority && <small>{caption(priority)} priority</small>}
                  {tags.map((tag, i) => (
                    <small key={i}>#{tag}</small>
                  ))}
                  {links(marker)}
                </div>
              )}
            </li>
          )
        })}
      </ol>
    )
    if (summary)
      return (
        <details className="beat-list">
          <summary>Beats ({all.length})</summary>
          {issue && <p role="alert">{issue}</p>}
          {list}
          {add}
        </details>
      )
    if (filter !== 'all' && filter !== kind && !statuses[kind].includes(filter)) return null
    return (
      <section className="beat-list">
        <h3>
          {caption(kind)}s{' '}
          <small>{kind === 'beat' ? `${done} / ${total} written` : `${total - done} unresolved`}</small>
        </h3>
        {kind === 'beat' && total > 0 && <progress aria-label="Beats written" max={total} value={done} />}
        {visible.length ? (
          list
        ) : (
          <p>
            No {kind}s{all.length ? ' match' : ' yet'}.
          </p>
        )}
        {add}
      </section>
    )
  }

  if (summary) return group('beat')
  return (
    <section className="annotations" aria-label="Chapter annotations">
      <input
        type="search"
        aria-label="Search annotations"
        placeholder="Search details, tags, names…"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      <select aria-label="Filter annotations" value={filter} onChange={(e) => setFilter(e.target.value)}>
        <option value="all">All annotations</option>
        {(['beat', 'note'] as const).map((kind) => (
          <optgroup key={kind} label={caption(kind) + 's'}>
            <option value={kind}>All {kind}s</option>
            {statuses[kind].map((status) => (
              <option key={status} value={status}>
                {caption(status)}
              </option>
            ))}
          </optgroup>
        ))}
      </select>
      {issue && <p role="alert">{issue}</p>}
      {group('beat')}
      {group('note')}
    </section>
  )
}
