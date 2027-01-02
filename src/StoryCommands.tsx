import { identifiedScene, sceneId, readScene, sceneFields } from './scenes'
import { useState } from 'react'
import { closeHistory } from '@milkdown/kit/prose/history'
import { TextSelection } from '@milkdown/kit/prose/state'
import type { EditorView } from '@milkdown/kit/prose/view'
import { Modal } from './Modal'
import type { EditorEntity } from './types/vault'

export const commands = {
  beat: 'Story Beat',
  scene: 'Scene break',
  note: 'Editorial note',
  epigraph: 'Epigraph',
  character: 'Character',
  location: 'Location',
  item: 'Item',
  link: 'Link',
  snapshot: 'Snapshot',
  goal: 'Writing goal',
  export: 'Export',
}
export type StoryCommand = keyof typeof commands

// Crepe passes the slash query to custom commands as ordinary paragraph text.
export function consumeQuery(view: EditorView) {
  const { selection, tr } = view.state
  const { $from } = selection
  if (!selection.empty || !$from.depth || !$from.parent.isTextblock) return false
  if ($from.parent.content.size === 0) return true
  if (!$from.parent.textContent.startsWith('/') || $from.pos !== $from.end()) return false
  view.dispatch(closeHistory(tr.delete($from.start(), $from.pos)))
  return true
}

interface Props {
  command: StoryCommand
  breakPos?: number
  view: EditorView
  entities: EditorEntity[]
  close: () => void
}

function fuzzy(text: string, search: string) {
  let start = 0
  const value = text.toLowerCase()
  for (const ch of search.toLowerCase().trim()) {
    start = value.indexOf(ch, start) + 1
    if (!start) return false
  }
  return true
}

const pickerKinds: Partial<Record<StoryCommand, EditorEntity['kind']>> = {
  character: 'person',
  location: 'place',
  item: 'object',
}

function Picker({ command, view, entities, close }: Props) {
  const [query, search] = useState('')
  const [selected, select] = useState(0)
  const kind = pickerKinds[command]
  const matches = entities
    .filter(
      (entity) =>
        (!kind || kind === entity.kind) &&
        [entity.name, entity.key, ...entity.aliases].some((text) => fuzzy(text, query)),
    )
    .slice(0, 8)
  const choose = (index: number) => {
    const entity = matches[index]
    if (!entity || view.isDestroyed) return
    const target = entity.name.toLowerCase() === entity.key ? entity.name : entity.key
    view.dispatch(view.state.tr.insertText('[[' + target + ']]').scrollIntoView())
    close()
  }
  const rect = view.coordsAtPos(view.state.selection.from)
  return (
    <Modal
      className="story-picker"
      aria-label={commands[command]}
      onCancel={close}
      style={{
        left: Math.max(8, Math.min(rect.left, innerWidth - 320)),
        top: Math.max(8, Math.min(rect.bottom + 6, innerHeight - 350)),
      }}
    >
      <input
        autoFocus
        placeholder={'Find ' + commands[command].toLowerCase()}
        aria-label="Search Story Bible"
        value={query}
        onChange={(event) => {
          search(event.target.value)
          select(0)
        }}
        onKeyDown={(event) => {
          if (!matches.length || event.nativeEvent.isComposing) return
          if (event.key === 'Enter') choose(selected)
          else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
            event.preventDefault()
            select((selected + (event.key === 'ArrowUp' ? -1 : 1) + matches.length) % matches.length)
          }
        }}
      />
      {!matches.length && <p>No matching indexed entries. Open a vault with saved Story Bible entries.</p>}
      {matches.map((entity, i) => (
        <button key={entity.key} aria-pressed={i === selected} onClick={() => choose(i)}>
          {entity.name}
        </button>
      ))}
    </Modal>
  )
}

export function StoryDialog(props: Props) {
  const { command, view, close, breakPos } = props
  if (command === 'link' || pickerKinds[command]) return <Picker {...props} />
  const scene = command === 'scene'
  const fields = scene ? sceneFields : ['Quotation', 'Attribution']
  const heading = breakPos === undefined ? commands[command] : 'Edit scene details'
  const markerPos = breakPos === undefined ? undefined : breakPos + 1
  const next = markerPos === undefined ? null : view.state.doc.nodeAt(markerPos)
  const existing = next?.type.name === 'scene_marker' ? next : null
  const initial = readScene(String(existing?.attrs.value ?? ''))
  return (
    <Modal onCancel={close} aria-label={heading}>
      <form
        className="beat-form"
        onSubmit={(event) => {
          event.preventDefault()
          if (view.isDestroyed) return close()
          const values = new FormData(event.currentTarget)
          const parts = fields.map((label) => String(values.get(label)).trim())
          const {
            schema,
            tr,
            selection: { $from },
          } = view.state
          const { paragraph, hr, blockquote, scene_marker } = schema.nodes
          const blocks = []
          if (scene) {
            const label = parts
              .map((part, i) => part && fields[i] + ': ' + part)
              .filter(Boolean)
              .join(' | ')
            const value = view.dom.dataset.chapter
              ? identifiedScene(label, sceneId(String(existing?.attrs.value ?? '')))
              : label
            if (breakPos !== undefined && markerPos !== undefined) {
              if (tr.doc.nodeAt(breakPos)?.type !== hr || parts.every((part, i) => part === initial[i]))
                return close()
              if (value)
                tr.replaceWith(
                  markerPos,
                  markerPos + (existing?.nodeSize ?? 0),
                  scene_marker.create({ value }),
                )
              else if (existing) tr.delete(markerPos, markerPos + existing.nodeSize)
              view.dispatch(closeHistory(tr))
              return close()
            }
            blocks.push(hr.create({ stars: true }))
            if (value) blocks.push(scene_marker.create({ value }))
          } else {
            if (!parts[0]) return
            const lines = [paragraph.create(null, schema.text(parts[0]))]
            if (parts[1]) lines.push(paragraph.create(null, schema.text('— ' + parts[1])))
            blocks.push(blockquote.create(null, lines))
          }
          const start = $from.before()
          tr.replaceWith(start, $from.after(), [...blocks, paragraph.create()])
          const caret = start + blocks.reduce((n, block) => n + block.nodeSize, 0) + 1
          tr.setSelection(TextSelection.create(tr.doc, caret))
          view.dispatch(closeHistory(tr).scrollIntoView())
          close()
        }}
      >
        <h2>{heading}</h2>
        {fields.map((field, i) => (
          <label key={field}>
            {field}
            <input
              name={field}
              data-story-links={
                scene && field !== 'Title'
                  ? field === 'POV'
                    ? 'person'
                    : field === 'Location'
                      ? 'place'
                      : 'all'
                  : undefined
              }
              defaultValue={scene ? initial[i] : undefined}
              autoFocus={!i}
              required={!scene && !i}
              pattern={scene ? '(?!.*--)(?!.* \\| ID: ).*' : i === 0 ? '.*\\S.*' : undefined}
              title={scene ? 'Avoid double hyphens and the reserved | ID: separator' : undefined}
            />
          </label>
        ))}
        <button>
          {breakPos !== undefined ? 'Save scene' : scene ? 'Insert scene break' : 'Insert epigraph'}
        </button>
      </form>
    </Modal>
  )
}
