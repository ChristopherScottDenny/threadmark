import { sceneLabel, identifiedScene, sceneId } from './scenes'
import { parseItems } from './listItems'
import {
  caption,
  priorities,
  readAnnotation,
  statuses,
  writeAnnotation,
  type AnnotationKind,
} from './annotations'
import { closeHistory, isHistoryTransaction } from '@milkdown/kit/prose/history'
import { $node, $prose, $remark } from '@milkdown/kit/utils'
import { Plugin, TextSelection, type Transaction } from '@milkdown/kit/prose/state'
import type { EditorView } from '@milkdown/kit/prose/view'

// CommonMark's HTML transformer wraps standalone comments in a paragraph.
const parseMarkers = $remark('parseBeats', () => () => (tree) => {
  for (const block of tree.children) {
    if (block.type !== 'paragraph' || block.children.length !== 1) continue
    const child = block.children[0]
    if (child.type !== 'html') continue
    const match = /^<!-- (beat|note|scene|beat-end): (.+) -->$/.exec(child.value)
    if (match) {
      Object.assign(block, { type: match[1] + '_marker', value: match[2] })
      continue
    }
    const yaml = /^<!-- (beat|note):(\n[\s\S]+)\n-->$/.exec(child.value.replace(/\r\n/g, '\n'))
    if (yaml && readAnnotation(yaml[1] as AnnotationKind, yaml[2])) {
      Object.assign(block, { type: yaml[1] + '_marker', value: yaml[2] })
    }
  }
})

type Kind = 'beat' | 'note' | 'scene'

function marker(kind: Kind | 'beat-end') {
  const name = kind + '_marker'
  const attribute = 'data-' + kind
  return $node(name, () => ({
    group: 'block',
    atom: true,
    draggable: kind === 'note',
    selectable: true,
    attrs: { value: {} },
    toDOM: (node) => {
      const el = document.createElement('div')
      const value: string = String(node.attrs.value ?? '')
      el.setAttribute(attribute, value)
      if (kind === 'beat-end') {
        el.hidden = true
      } else if (kind === 'scene') {
        el.textContent = sceneLabel(value)
      } else {
        const content = document.createElement('span')
        const fields = readAnnotation(kind, value)
        const structured = value.startsWith('\n') && !!fields
        const label = fields?.label ?? value
        if (structured && fields) {
          const heading = document.createElement('strong')
          heading.textContent = label
          const status = document.createElement('small')
          status.textContent = caption(fields.status)
          content.append(heading, status)
          const info = document.createElement('span')
          info.className = 'annotation-info'
          info.textContent = [
            fields.details,
            [
              fields.priority && caption(fields.priority) + ' priority',
              ...fields.characters,
              fields.location,
              ...fields.tags.map((tag) => '#' + tag),
            ]
              .filter(Boolean)
              .join('  ·  '),
          ]
            .filter(Boolean)
            .join('\n')
          content.append(info)
        } else content.textContent = value
        const toggle = document.createElement('button')
        toggle.type = 'button'
        function render(mode: string) {
          el.dataset.display = mode
          toggle.ariaExpanded = String(mode !== 'margin')
          const action =
            mode === 'margin' ? 'Expand' : mode === 'expanded' && structured ? 'Compact' : 'Minimize'
          toggle.ariaLabel = action + ' ' + kind + ' · ' + label
          toggle.title = action + ' ' + label
          content.hidden = mode === 'margin'
        }
        // Keep the toggle separate from ProseMirror's click-to-edit handler.
        toggle.onmousedown = (event) => {
          event.preventDefault()
          event.stopPropagation()
        }
        toggle.onkeydown = (event) => {
          if (event.key === 'Enter' || event.key === ' ') event.stopPropagation()
        }
        toggle.onclick = (event) => {
          event.stopPropagation()
          render(
            el.dataset.display === 'margin'
              ? 'expanded'
              : el.dataset.display === 'expanded' && structured
                ? 'compact'
                : 'margin',
          )
        }
        el.append(toggle, content)
        render('expanded')
      }
      return el
    },
    parseDOM: [{ tag: 'div[' + attribute + ']', getAttrs: (el) => ({ value: el.getAttribute(attribute) }) }],
    parseMarkdown: {
      match: (node) => node.type === name,
      runner: (state, node, type) => {
        state.addNode(type, { value: node.value })
      },
    },
    toMarkdown: {
      match: (node) => node.type.name === name,
      runner: (state, node) => {
        const value: string = String(node.attrs.value ?? '')
        state.addNode(
          'html',
          undefined,
          value.startsWith('\n')
            ? '<!-- ' + kind + ':' + value + '\n-->'
            : '<!-- ' + kind + ': ' + value + ' -->',
        )
      },
    },
  }))
}

export type BeatEdit = { value: string; transaction(text: string): Transaction }
export const beatEditors = new WeakMap<EditorView, (edit: BeatEdit) => void>()

export function editBeat(view: EditorView, pos: number, value: string, end = pos, kind: Kind = 'beat') {
  const original = view.state.doc
  function transaction(text: string) {
    if (kind === 'scene' && view.dom.dataset.chapter) text = identifiedScene(text, sceneId(value))
    const { tr, schema } = view.state
    if (value) tr.setNodeMarkup(pos, undefined, { value: text })
    else {
      tr.replaceWith(pos, end, [
        schema.nodes[kind + '_marker'].create({ value: text }),
        schema.nodes.paragraph.create(),
      ])
      tr.setSelection(TextSelection.create(tr.doc, pos + 2))
    }
    return closeHistory(tr).scrollIntoView()
  }
  const edit = kind === 'beat' && beatEditors.get(view)
  if (edit)
    return edit({
      value,
      transaction(text) {
        if (view.isDestroyed || view.state.doc !== original)
          throw Error('The manuscript changed. Reopen this beat.')
        return transaction(text)
      },
    })
  showMarkerDialog(
    kind,
    kind === 'scene' ? sceneLabel(value) : value,
    (text) => {
      if (!view.isDestroyed) view.dispatch(transaction(text))
    },
    !!view.dom.dataset.chapter,
    () => {
      if (!view.isDestroyed) view.focus()
    },
  )
}

export function showMarkerDialog(
  kind: Kind,
  value: string,
  save: (text: string) => void | false,
  chapter = false,
  onClose?: () => void,
  extra?: HTMLElement,
) {
  const dialog = document.createElement('dialog')
  const beat = kind === 'beat'
  const titles = { beat: 'Story Beat', scene: 'Scene details', note: 'Editorial note' }
  dialog.setAttribute('aria-label', titles[kind])
  dialog.innerHTML = `<form method="dialog" class="beat-form">
    <h2>${titles[kind]}</h2>
    <label>${beat ? 'Label' : 'Text'} <input required autofocus ${beat ? 'data-story-links="all"' : ''}></label>
    ${
      kind === 'scene'
        ? ''
        : `
      <div class="annotation-options">
        <label>Status<select name="status"></select></label>
        ${beat ? '' : '<label>Priority<select name="priority"></select></label>'}
      </div>
      <label>Details<textarea name="details" ${beat ? 'data-story-links="all"' : ''} rows="4" placeholder="Optional"></textarea></label>
      ${
        beat
          ? `<label>Characters<input name="characters" data-story-links="person" placeholder="[[Elena]], [[Adrian]]"></label>
        <label>Location<input name="location" data-story-links="place" placeholder="[[Station]]"></label>`
          : ''
      }
      <label>Tags<input name="tags" placeholder="Comma-separated"></label>`
    }
    <div><button type="submit">Save ${kind}</button><button type="button">Cancel</button></div>
  </form>`
  const submit = dialog.querySelector<HTMLButtonElement>('button[type=submit]')!
  dialog.querySelector('button[type=button]')!.addEventListener('click', () => dialog.close())
  if (extra) submit.parentElement!.before(extra)
  const label = dialog.querySelector('input')!
  const fields = kind === 'scene' ? undefined : readAnnotation(kind, value)
  label.value = fields?.label ?? value
  const displayList = (items: string[]) => items.map((item) => item.replace(/([\\,])/g, '\\$1')).join(', ')
  const control = (name: string) =>
    dialog.querySelector<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>('[name=' + name + ']')!
  if (fields && kind !== 'scene') {
    const options = (key: string, choices: string[], selected: string) => {
      const select = control(key) as HTMLSelectElement
      for (const choice of new Set([...choices, selected]))
        select.add(new Option(caption(choice) || 'None', choice))
      select.value = selected
    }
    options('status', statuses[kind], fields.status)
    control('details').value = fields.details
    control('tags').value = displayList(fields.tags)
    if (beat) {
      control('characters').value = displayList(fields.characters)
      control('location').value = fields.location
    } else options('priority', ['', ...priorities], fields.priority)
  }
  dialog.oninput = () => label.setCustomValidity('')
  dialog.onsubmit = (event) => {
    let text = label.value.trim()
    if (fields && kind !== 'scene') {
      const list = (key: string, original: string[]) => {
        const input = control(key).value
        return input === displayList(original) ? original : parseItems(input).values
      }
      text = writeAnnotation(kind, value, {
        ...fields,
        ...(beat && !fields.id && chapter ? { id: crypto.randomUUID() } : {}),
        label: text,
        details: control('details').value,
        status: control('status').value,
        tags: list('tags', fields.tags),
        ...(beat
          ? { characters: list('characters', fields.characters), location: control('location').value.trim() }
          : { priority: control('priority').value }),
      })
    }
    if (!label.value.trim() || text.includes('--')) {
      event.preventDefault()
      label.setCustomValidity('Enter a label and avoid double hyphens in comments.')
      label.reportValidity()
      return
    }
    if (save(text) === false) event.preventDefault()
  }
  dialog.onclose = () => {
    dialog.remove()
    onClose?.()
  }
  document.body.append(dialog)
  dialog.showModal()
  label.select()
  return { dialog, submit }
}

export function insertBeat(view: EditorView, kind: Kind = 'beat') {
  const { $from } = view.state.selection
  if (!$from.parent.isTextblock)
    return editBeat(view, view.state.selection.to, '', view.state.selection.to, kind)
  const empty =
    /^\s*(?:\/\w*)?$/.test($from.parent.textContent) &&
    $from.parent.textContent.length === $from.parent.content.size
  editBeat(view, empty ? $from.before() : $from.after(), '', $from.after(), kind)
}

const clicks = $prose(
  () =>
    new Plugin({
      props: {
        handleClickOn(view, _, node, pos) {
          if (!['beat_marker', 'scene_marker', 'note_marker'].includes(node.type.name)) return false
          editBeat(view, pos, String(node.attrs.value ?? ''), pos, node.type.name.split('_')[0] as Kind)
          return true
        },
      },
    }),
)

// Apply identity changes in the same undo step as a structural edit.
// Ordinary typing and opening a legacy chapter leave the source alone.
export const sceneIdentity = $prose(
  () =>
    new Plugin({
      appendTransaction(transactions, previous, state) {
        if (!transactions.some((t) => t.docChanged) || transactions.some(isHistoryTransaction)) return
        const { hr, scene_marker } = state.schema.nodes
        const { doc, tr } = state
        const starts = [0]
        let oldCount = 1
        previous.doc.forEach((node) => {
          if (node.type === hr) oldCount++
        })
        doc.forEach((node, pos) => {
          if (node.type === hr) starts.push(pos + node.nodeSize)
        })
        if (oldCount === starts.length) return
        if (oldCount > starts.length) {
          // A deleted divider can leave its header inside the preceding scene.
          const formerHeaders = new Set<string>()
          let first = true
          previous.doc.forEach((node) => {
            if (first && node.type === scene_marker) formerHeaders.add(String(node.attrs.value ?? ''))
            first = node.type === hr
          })
          const orphans: number[] = []
          doc.forEach((node, pos) => {
            if (
              node.type === scene_marker &&
              formerHeaders.has(String(node.attrs.value ?? '')) &&
              !starts.includes(pos)
            )
              orphans.push(pos)
          })
          for (const pos of orphans.reverse()) tr.delete(pos, pos + 1)
        } else {
          for (const pos of starts.reverse()) {
            const node = doc.nodeAt(pos)
            if (node?.type === scene_marker) {
              if (!sceneId(String(node.attrs.value ?? '')))
                tr.setNodeMarkup(pos, undefined, { value: identifiedScene(String(node.attrs.value ?? '')) })
            } else tr.insert(pos, scene_marker.create({ value: identifiedScene('') }))
          }
        }
        return tr.docChanged ? tr : undefined
      },
    }),
)

export const beats = [
  ...parseMarkers,
  marker('beat'),
  marker('beat-end'),
  marker('note'),
  marker('scene'),
  clicks,
]
