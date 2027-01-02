import { chapterCatalog, chapterLinks } from './chapterLinks'
import { saveDocument } from './saveDocument'
import { copyChapter } from './plotting'
import { useEffect, useMemo, useState } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { isMap, parseDocument, type Document } from 'yaml'
import { Modal } from './Modal'
import { orderedFiles, title } from './Explorer'
import { insertScene, removeScene, sceneCounts, sceneFields, sceneText, splitScenes } from './scenes'
import type { ManuscriptChange, RemovedManuscript, VaultFile, VaultSnapshot } from './types/vault'

export type ManuscriptAction = {
  operation: 'new' | 'above' | 'below' | 'rename' | 'duplicate' | 'delete' | 'add' | 'trash'
  path?: string
  scene?: number
}

export interface Outcome {
  vault: VaultSnapshot
  open?: number
  scene?: number
  removed?: number
}

function metadata(source = '') {
  const doc: Document = parseDocument(source, { intAsBigInt: true })
  if (!doc.contents) doc.contents = doc.createNode({})
  if (doc.errors.length || doc.warnings.length || !isMap(doc.contents))
    throw new Error('Check the chapter frontmatter before continuing.')
  return doc
}

function newChapter(
  files: VaultFile[],
  file: VaultFile | undefined,
  operation: string,
  name?: string,
): ManuscriptChange {
  const chapters = orderedFiles(files.filter((entry) => entry.path.startsWith('Chapters/')))
  const at = file ? chapters.indexOf(file) + (operation === 'above' ? 0 : 1) : chapters.length
  const copy = operation === 'duplicate' ? file : undefined
  const doc = metadata(copy?.frontmatter)
  const positions = []
  let position = 0
  for (let i = 0; i <= chapters.length; i++) {
    if (i === at) doc.set('position', ++position)
    const entry = chapters[i]
    if (!entry) break
    const old = entry.navigation.position
    if (old != null && !Number.isSafeInteger(old))
      throw new Error('Chapter position exceeds the supported range.')
    if (old != null && old > position) {
      position = old
      continue
    }
    const updated = metadata(entry.frontmatter)
    updated.set('position', ++position)
    positions.push({ index: files.indexOf(entry), frontmatter: updated.toString({ lineWidth: 0 }) })
  }
  if (!Number.isSafeInteger(position)) throw new Error('No available chapter position.')
  if (operation === 'new') return { action: 'append', title: name ?? null, positions }
  doc.set('id', crypto.randomUUID())
  doc.set('title', name)
  if (!copy) doc.set('status', 'draft')
  return {
    action: 'insert',
    frontmatter: doc.toString({ lineWidth: 0 }),
    body: copy ? copyChapter(copy) : '',
    positions,
  }
}

const manage = (change: ManuscriptChange) => invoke<VaultSnapshot>('manage_manuscript', { change })

export async function createChapter(
  files: VaultFile[],
  file?: VaultFile,
  operation = 'new',
  name?: string,
): Promise<Outcome> {
  const vault = await manage(newChapter(files, file, operation, name))
  return { vault, open: vault.files.length - 1 }
}

interface Props {
  request: ManuscriptAction
  vault: VaultSnapshot
  busy: boolean
  error: string
  close: () => void
  run: (work: () => Promise<Outcome>) => void
}

export function Manuscript({ request, vault, busy, error, close, run }: Props) {
  const { operation, path, scene } = request
  const index = vault.files.findIndex((entry) => entry.path === path)
  const file = vault.files[index]
  const scenes = useMemo(() => (file ? splitScenes(file.body) : []), [file])
  const source = scene === undefined ? undefined : scenes[scene]
  const isScene = scene !== undefined || operation === 'add'
  const kind = isScene ? 'scene' : 'chapter'
  const name = source?.name ?? (file ? title(file) : '')
  const deleting = operation === 'delete'
  const copying = operation === 'duplicate'
  const editing = operation === 'rename'
  const trash = operation === 'trash'
  const heading = trash
    ? 'Manuscript Trash'
    : deleting
      ? 'Move “' + name + '” to Trash?'
      : editing
        ? isScene
          ? 'Edit scene details'
          : 'Rename chapter'
        : (copying ? 'Duplicate ' : 'New ') + kind
  const [items, setItems] = useState<RemovedManuscript[]>()
  const [failure, setFailure] = useState('')
  useEffect(() => {
    if (trash)
      invoke<RemovedManuscript[]>('manuscript_trash').then(setItems, (reason) => setFailure(String(reason)))
  }, [trash])
  const counts = deleting && sceneCounts(source?.fragment ?? file.body)

  async function apply(values: FormData): Promise<Outcome> {
    if (scene !== undefined && !source) throw new Error('Scene changed. Choose the scene again.')
    const text = String(values.get('Title') ?? '').trim()
    if (deleting && scene === undefined) {
      return { vault: await manage({ action: 'delete_chapter', index }), removed: index }
    }
    if (!isScene && !editing) {
      if (!text) throw new Error('Enter a chapter title.')
      return createChapter(vault.files, file, operation, text)
    }
    if (deleting && source && scene !== undefined) {
      const remaining = removeScene(file.body, scenes, scene)
      return {
        vault: await manage({
          action: 'delete_scene',
          index,
          scene,
          title: name,
          fragment: source.fragment,
          remaining,
        }),
        open: index,
        scene: Math.max(0, scene - 1),
      }
    }
    let saved: VaultFile
    let destination: number | undefined
    if (isScene) {
      const details = sceneFields.map((key) => String(values.get(key) ?? '').trim())
      if (!details.some(Boolean) && !file.body.trim() && !editing && !copying) {
        throw new Error('Enter a title or scene details to start this empty chapter.')
      }
      const text = sceneText(details, editing || copying ? source : undefined)
      const fragment = copying ? copyChapter({ ...file, body: text }) : text
      destination = !file.body.trim()
        ? 0
        : scene === undefined
          ? scenes.length
          : scene + (operation === 'below' || copying ? 1 : 0)
      const body =
        editing && source
          ? file.body.slice(0, source.text) +
            (source.text ? '\n\n' : '') +
            fragment +
            file.body.slice(source.end)
          : insertScene(file.body, destination, fragment)
      const yaml: Document = parseDocument(file.frontmatter ?? '', { intAsBigInt: true })
      if (!yaml.contents) yaml.contents = yaml.createNode({})
      const links = chapterLinks(undefined, yaml, chapterCatalog(vault.files), details)
      saved = await saveDocument(index, file, body, links.added)
    } else {
      if (!text) throw new Error('Enter a chapter title.')
      const doc = metadata(file.frontmatter)
      doc.set('title', text)
      saved = await saveDocument(index, file, null, doc)
    }
    return {
      vault: { ...vault, files: vault.files.map((entry, i) => (i === index ? saved : entry)) },
      open: index,
      scene: destination,
    }
  }

  function restore(item: RemovedManuscript) {
    run(async () => {
      const chapter = vault.files.find((entry) => entry.path === item.path)
      if (item.scene !== null && !chapter) throw new Error('Restore the original chapter first.')
      const destination =
        item.scene !== null && chapter
          ? Math.min(item.scene, chapter.body.trim() ? splitScenes(chapter.body).length : 0)
          : undefined
      const body =
        destination !== undefined && chapter
          ? insertScene(chapter.body, destination, item.fragment ?? '')
          : null
      const next = await manage({ action: 'restore', id: item.id, body })
      return {
        vault: next,
        open: next.files.findIndex((entry) => entry.path === item.path),
        scene: destination,
      }
    })
  }
  const defaults = (editing || copying) && source ? [...source.details] : ['', '', '', '']
  if (copying) defaults[3] = name + ' (copy)'
  return (
    <Modal
      className="sheet-trash manuscript-dialog"
      aria-label={heading}
      onCancel={(event) => {
        event.preventDefault()
        if (!busy) close()
      }}
    >
      <div className="sheet-kicker">Manuscript</div>
      <h2>{heading}</h2>
      {(error || failure) && <p role="alert">{error || failure}</p>}
      {trash ? (
        <>
          {!items && !failure && <p>Loading…</p>}
          {!items?.length && items && <p>Manuscript Trash is empty.</p>}
          {items?.map((item) => (
            <div className="trashed-entry" key={item.id}>
              <div>
                <strong>{item.title}</strong>
                <small>
                  {item.scene === null ? 'Chapter' : 'Scene ' + (item.scene + 1)} · {item.path}
                </small>
                <small>{new Date(item.deleted_at * 1000).toLocaleString()}</small>
              </div>
              <button disabled={busy} onClick={() => restore(item)}>
                Restore
              </button>
            </div>
          ))}
          <div className="sheet-footer">
            <button disabled={busy} onClick={close}>
              Done
            </button>
          </div>
        </>
      ) : (
        <form
          onSubmit={(event) => {
            event.preventDefault()
            const values = new FormData(event.currentTarget)
            run(() => apply(values))
          }}
        >
          {counts ? (
            <>
              <dl>
                <dt>Words</dt>
                <dd>{source ? counts.words : file.words}</dd>
                {!source && (
                  <>
                    <dt>Scenes</dt>
                    <dd>{scenes.length}</dd>
                  </>
                )}
                <dt>Story beats</dt>
                <dd>{counts.beats}</dd>
                <dt>Editorial notes</dt>
                <dd>{counts.notes}</dd>
              </dl>
              <p>You can restore this {kind} and its annotations from Manuscript Trash.</p>
              {counts.beats > 0 && (
                <p>
                  Plot threads keep their links. Linked beats will appear as missing until you restore this{' '}
                  {kind} or unlink them in Story Timeline.
                </p>
              )}
            </>
          ) : isScene ? (
            [3, 0, 1, 2].map((i) => (
              <label key={i}>
                {sceneFields[i]}
                <input
                  autoFocus={i === 3}
                  name={sceneFields[i]}
                  defaultValue={defaults[i]}
                  disabled={busy}
                  data-story-links={i === 3 ? undefined : ['all', 'person', 'place'][i]}
                />
              </label>
            ))
          ) : (
            <label>
              Chapter title
              <input
                autoFocus
                required
                name="Title"
                disabled={busy}
                defaultValue={copying ? name + ' (copy)' : editing ? name : ''}
              />
            </label>
          )}
          <div className="sheet-footer">
            <button type="button" disabled={busy} onClick={close}>
              Cancel
            </button>
            <button disabled={busy} className={deleting ? 'danger' : ''}>
              {deleting ? 'Move to Trash' : (editing ? 'Save ' : copying ? 'Duplicate ' : 'Create ') + kind}
            </button>
          </div>
        </form>
      )}
    </Modal>
  )
}
