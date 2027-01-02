import { identifyScenes, splitScenes } from './scenes'
import { fromMarkdown } from 'mdast-util-from-markdown'
import { parseDocument, stringify } from 'yaml'
import { readAnnotation, writeAnnotation } from './annotations'
import type { ChapterEdit, VaultFile } from './types/vault'

export const milestones = ['introduction', 'development', 'turning-point', 'climax', 'resolution']
export type Membership = { id: string; milestone?: string }
export type Thread = { id: string; title: string; color: string; beats: Membership[] }
export type Threads = Record<string, string>
const valid = (id: unknown): id is string =>
  typeof id === 'string' && /^[\w][\w.-]*$/.test(id) && !id.includes('--')
const front = /^---\r?\n([\s\S]*?)^---[ \t]*(?:\r?\n|$)/m

export function readThread(text: string): Thread {
  const match = front.exec(text)
  if (!match || match.index) throw Error('Missing thread frontmatter')
  const doc = parseDocument(match[1])
  if (doc.errors.length || doc.warnings.length) throw Error('Invalid YAML')
  const t = doc.toJS({ maxAliasCount: 0 }) as Thread
  if (
    !valid(t?.id) ||
    typeof t.title !== 'string' ||
    !t.title.trim() ||
    typeof t.color !== 'string' ||
    !/^#[a-f0-9]{6}$/i.test(t.color) ||
    !Array.isArray(t.beats) ||
    !t.beats.every((b: Membership) => valid(b?.id) && (!b.milestone || typeof b.milestone === 'string')) ||
    new Set(t.beats.map((b: Membership) => b.id)).size !== t.beats.length
  )
    throw Error('Invalid thread fields')
  return t
}

export function writeThread(t: Thread, previous?: string) {
  if (!previous) return '---\n' + stringify(t) + '---\n'
  const match = front.exec(previous)!
  const doc = parseDocument(match[1])
  const old = readThread(previous)
  for (const key of ['title', 'color', 'beats'] as const) {
    if (JSON.stringify(old[key]) !== JSON.stringify(t[key])) doc.set(key, t[key])
  }
  return '---\n' + doc.toString() + '---\n' + previous.slice(match[0].length)
}

export function markerValue(raw: string) {
  return raw.replace(/\r\n/g, '\n').slice('<!-- beat:'.length, -4).replace(/^ /, '')
}

export function updateBeat(file: VaultFile, beat: Beat | undefined, value: string): ChapterEdit[] {
  const fields = readAnnotation('beat', value)
  if (!fields?.id || !fields.label.trim() || value.includes('--')) throw Error('Invalid beat marker.')
  if (beat && value === markerValue(beat.raw)) return []
  return putBeat(file, beat, fields.id, value)
}

function putBeat(file: VaultFile, beat: Beat | undefined, id: string, next: string): ChapterEdit[] {
  const raw = next.startsWith('\n') ? '<!-- beat:' + next + '\n-->' : '<!-- beat: ' + next + ' -->'
  if (!beat) {
    const separator =
      !file.body || /(?:\r?\n){2}$/.test(file.body) ? '' : file.body.endsWith('\n') ? '\n' : '\n\n'
    const body = file.body + separator + raw + '\n'
    if (!indexBeats([{ ...file, body }]).beats.some((b) => b.id === id)) {
      throw Error(
        'Cannot append a beat here. Check for an unclosed Markdown block at the end of the chapter.',
      )
    }
    return [{ path: file.path, before: file.body, body }]
  }
  return [
    {
      path: file.path,
      before: file.body,
      body: file.body.slice(0, beat.from) + raw + file.body.slice(beat.to),
    },
  ]
}

type Mark = {
  scene: number
  sceneId?: string
  sceneName?: string
  from: number
  to: number
  raw: string
  id: string
  label: string
}
const cache = new WeakMap<VaultFile, Mark[]>()
function marks(file: VaultFile) {
  const saved = cache.get(file)
  if (saved) return saved
  const list: Mark[] = []
  if (!file.body.includes('<!-- beat')) return list
  const root = fromMarkdown(file.body)
  const scenes = splitScenes(file.body, root)
  let scene = 1
  for (const block of root.children) {
    if (block.type === 'thematicBreak') scene++
    if (block.type !== 'html') continue
    const from = block.position!.start.offset!,
      to = block.position!.end.offset!
    const current = scenes[scene - 1]
    const location = {
      from,
      to,
      scene,
      sceneId: current.id,
      sceneName: scenes.length > 1 || current.label ? current.name : undefined,
    }
    const raw = file.body.slice(from, to)
    const text = raw.replace(/\r\n/g, '\n')
    const match = /^<!-- beat:(?: (.+) |(\n[\s\S]+)\n)-->$/.exec(text)
    if (!match) continue
    const fields = readAnnotation('beat', match[2] ?? match[1])
    if (fields) list.push({ ...location, raw, id: fields.id ?? '', label: fields.label })
  }
  cache.set(file, list)
  return list
}

export type Beat = Mark & { chapter: number }
export function indexBeats(files: VaultFile[]) {
  const all = files.flatMap((file, chapter) => marks(file).map((mark) => ({ ...mark, chapter })))
  const errors: string[] = []
  const beats: Beat[] = []
  const groups = new Map<string, Beat[]>()
  for (const mark of all) {
    if (!mark.id) continue
    if (!groups.has(mark.id)) groups.set(mark.id, [])
    groups.get(mark.id)!.push(mark)
  }
  for (const mark of all) {
    const group = groups.get(mark.id) ?? []
    if (!mark.id) {
      beats.push(mark)
      continue
    }
    if (!valid(mark.id) || group.length !== 1) {
      errors.push('Check duplicate or invalid markers for ' + mark.id + ' in ' + files[mark.chapter].path)
    } else beats.push(mark)
  }
  return { beats, errors }
}

function identified(raw: string, id: string) {
  const value = markerValue(raw)
  const fields = readAnnotation('beat', value)!
  return '<!-- beat:' + writeAnnotation('beat', value, { ...fields, id }) + '\n-->'
}

export function copyChapter(file: VaultFile) {
  let body = file.body
  for (const m of [...marks(file)].reverse()) {
    body = body.slice(0, m.from) + identified(m.raw, crypto.randomUUID()) + body.slice(m.to)
  }
  return identifyScenes(body, true)
}

export function identifyBeat(file: VaultFile, beat: Beat, id: string): ChapterEdit[] {
  const body = file.body.slice(0, beat.from) + identified(beat.raw, id) + file.body.slice(beat.to)
  return [{ path: file.path, before: file.body, body }]
}

export type DraftBeat = {
  selected?: Assignment[]
  unlinked?: boolean
  id: string
  beat?: Beat
  chapter: number
  value: string
  label: string
  milestone?: string
}

export function prepareThread(files: VaultFile[], rows: DraftBeat[]) {
  const pending = new Map<number, ChapterEdit>()
  // Replace existing markers from the end so earlier offsets stay valid, then append in list order.
  const ordered = [...rows].sort((a, b) => (b.beat?.from ?? -1) - (a.beat?.from ?? -1))
  for (const { chapter, beat, id, value, label } of ordered) {
    if (!label.trim() || label.includes('--'))
      throw Error('Enter a beat label and avoid double hyphens in comments.')
    const fields = readAnnotation('beat', value)!
    if (beat?.id && value === markerValue(beat.raw) && label === fields.label) continue
    const next = writeAnnotation('beat', value, { ...fields, id, label: label.trim() })
    const file = files[chapter]
    const current = pending.get(chapter)?.body ?? file.body
    const [edit] = putBeat({ ...file, body: current }, beat, id, next)
    pending.set(chapter, { ...edit, before: file.body })
  }
  return {
    beats: rows.filter((row) => !row.unlinked).map(({ id, milestone }) => ({ id, milestone })),
    chapters: [...pending.values()],
  }
}

export type Arc = Thread & { name: string }
export type Assignment = { thread: string; milestone?: string }

export function threadList(source: Threads, errors: string[]) {
  const arcs: Arc[] = []
  for (const [name, text] of Object.entries(source)) {
    try {
      const thread = readThread(text)
      if (arcs.some((a) => a.id === thread.id)) throw Error('Duplicate thread ID')
      arcs.push({ ...thread, name })
    } catch (e) {
      errors.push(name + ' — ' + String(e))
    }
  }
  return arcs
}

export function assignments(arcs: Arc[], id?: string): Assignment[] {
  return arcs.flatMap((arc) => {
    const link = arc.beats.find((b) => b.id === id)
    return link ? [{ thread: arc.id, milestone: link.milestone }] : []
  })
}

// Combine all edits to a thread into one checked write, keeping other links in place.
export function assignmentEdits(source: Threads, arcs: Arc[], changes: Map<string, Assignment[]>) {
  return arcs.flatMap((arc) => {
    const beats = [...arc.beats]
    for (const [id, selected] of changes) {
      const index = beats.findIndex((b) => b.id === id)
      const next = selected.find((a) => a.thread === arc.id)
      if (!next) {
        if (index >= 0) beats.splice(index, 1)
      } else if (index < 0) beats.push({ id, milestone: next.milestone })
      else if (beats[index].milestone !== next.milestone) {
        beats[index] = { ...beats[index], milestone: next.milestone }
      }
    }
    if (beats.length === arc.beats.length && beats.every((b, i) => b === arc.beats[i])) return []
    const before = source[arc.name]
    return [{ name: arc.name, before, body: writeThread({ ...arc, beats }, before) }]
  })
}
