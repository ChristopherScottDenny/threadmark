import { useState, type DragEvent } from 'react'
import { Modal } from './Modal'
import type { OutlineItem, Organization, OrganizeRequest } from './types/vault'

interface Props {
  initialAdd: boolean
  state: Organization
  run: (request: OrganizeRequest) => void
  close: () => void
  busy: boolean
  error: string
}

const kinds = ['Act', 'Chapter', 'Scene', 'Beat']
function flatten(item: OutlineItem, depth = 0): { item: OutlineItem; depth: number }[] {
  return [{ item, depth }, ...item.children.flatMap((child) => flatten(child, depth + 1))]
}

export function Organizer({ initialAdd, state, run, close, busy, error }: Props) {
  const [source, select] = useState('')
  const [drag, dragging] = useState('')
  const [hint, preview] = useState('')
  const [adding, add] = useState(initialAdd)
  const rows = state.outline.children.flatMap((item) => flatten(item))
  const selected = rows.find((row) => row.item.address === (drag || source))
  const grouped = state.outline.children.length > 1
  function options({ item, depth }: (typeof rows)[number]) {
    if (!selected || item === selected.item) return []
    if (depth === selected.depth - 1 && (grouped || depth > 0)) return ['Into']
    return depth === selected.depth && item.address !== 'a0' ? ['Before', 'After'] : []
  }
  function move(value: string) {
    const [where, target] = value.split(' ')
    if (selected && target)
      run({ action: 'move', source: selected.item.address, target, after: where === 'After' })
    dragging('')
    preview('')
  }
  return (
    <Modal
      id="organizer"
      aria-label="Organize manuscript"
      onCancel={(event) => {
        event.preventDefault()
        if (!busy) close()
      }}
    >
      <div className="organize-tools">
        <strong>Organize manuscript</strong>
        <button
          disabled={busy}
          onClick={() => {
            add(!adding)
            select('')
          }}
        >
          + Act
        </button>
        <button disabled={busy || !state.undo} onClick={() => run({ action: 'undo' })}>
          Undo
        </button>
        <button disabled={busy} onClick={close}>
          Done
        </button>
      </div>
      <p>
        Drag above or below a row, or drop on its parent to append. Moves include prose and save immediately.
      </p>
      {adding && (
        <form
          onSubmit={(event) => {
            event.preventDefault()
            const data = new FormData(event.currentTarget)
            run({
              action: 'add',
              title: String(data.get('title')),
              description: String(data.get('description')),
            })
          }}
        >
          <input name="title" aria-label="Act title" placeholder="Act title" required autoFocus />
          <input name="description" aria-label="Description" placeholder="Description (optional)" />
          <button disabled={busy}>Create act</button>
        </form>
      )}
      {selected && !drag && (
        <form
          onSubmit={(event) => {
            event.preventDefault()
            move(String(new FormData(event.currentTarget).get('destination')))
          }}
        >
          <label>
            Move {selected.item.label}
            <select autoFocus key={source} name="destination" required defaultValue="">
              <option value="" disabled>
                Choose destination
              </option>
              {rows.flatMap((row) =>
                options(row).map((where) => {
                  const value = where + ' ' + row.item.address
                  return (
                    <option value={value} key={value}>
                      {value} · {row.item.label}
                    </option>
                  )
                }),
              )}
            </select>
          </label>
          <button disabled={busy}>Move</button>
          <button type="button" onClick={() => select('')}>
            Cancel
          </button>
        </form>
      )}
      {error && <p role="alert">{error}</p>}
      <div className="organize-list">
        {rows.map((row) => {
          const {
            item: { address, label, children },
            depth,
          } = row
          const loose = address === 'a0'
          if (loose && !grouped) return null
          const movable = !loose && !busy
          function destination(event: DragEvent) {
            const choices = options(row)
            if (!drag || !choices.length) return ''
            event.preventDefault()
            const rect = event.currentTarget.getBoundingClientRect()
            return (
              (choices.length === 1 || event.clientY < rect.top + rect.height / 2 ? choices[0] : choices[1]) +
              ' ' +
              address
            )
          }
          return (
            <div
              key={address}
              className="organize-row"
              style={{ paddingLeft: 8 + (depth - Number(!grouped)) * 20 }}
              data-drop={hint.split(' ')[1] === address ? hint.split(' ')[0] : undefined}
              draggable={movable}
              onDragStart={(event) => {
                event.dataTransfer.setData('text/plain', address)
                dragging(address)
                select('')
              }}
              onDragEnd={() => {
                dragging('')
                preview('')
              }}
              onDragOver={(event) => preview(destination(event))}
              onDrop={(event) => move(destination(event))}
              onContextMenu={(event) => {
                if (movable) {
                  event.preventDefault()
                  select(address)
                  add(false)
                }
              }}
            >
              <small>{loose ? '' : kinds[depth] + ' ' + address.replace(/^a/, '')}</small>
              <span>
                {label}
                {row.item.description && <small style={{ display: 'block' }}>{row.item.description}</small>}
              </span>
              {depth < 3 && <small>{children.length}</small>}
              {movable && (
                <button
                  aria-label={'Move ' + label}
                  onClick={() => {
                    select(address)
                    add(false)
                  }}
                >
                  Move…
                </button>
              )}
            </div>
          )
        })}
      </div>
    </Modal>
  )
}
