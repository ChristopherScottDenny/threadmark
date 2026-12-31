import { identifyScenes, splitScenes } from './scenes'
import { fromMarkdown } from 'mdast-util-from-markdown'
import { parseDocument, stringify } from 'yaml'
import { readAnnotation, writeAnnotation } from './annotations'
import type { ChapterEdit, VaultFile } from './types/vault'

export const milestones = ['introduction', 'development', 'turning-point', 'climax', 'resolution']
export type Membership = { id: string, milestone?: string }
export type Thread = { id: string, title: string, color: string, beats: Membership[] }
export type Threads = Record<string, string>
const valid = (id: unknown): id is string => typeof id === 'string' && /^[\w][\w.-]*$/.test(id) && !id.includes('--')
const front = /^---\r?\n([\s\S]*?)^---[ \t]*(?:\r?\n|$)/m

export function readThread(text: string): Thread {
  const match = front.exec(text)
  if (!match || match.index) throw Error('Missing thread frontmatter')
  const doc = parseDocument(match[1])
  if (doc.errors.length || doc.warnings.length) throw Error('Invalid YAML')
  const t = doc.toJS({ maxAliasCount: 0 })
  if (!valid(t?.id) || typeof t.title !== 'string' || !t.title.trim() || !/^#[a-f0-9]{6}$/i.test(t.color)
    || !Array.isArray(t.beats) || !t.beats.every((b: Membership) => valid(b?.id) && (!b.milestone || typeof b.milestone === 'string'))
    || new Set(t.beats.map((b: Membership) => b.id)).size !== t.beats.length) throw Error('Invalid thread fields')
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

export function beatFields(beat: Beat) {
  return readAnnotation('beat', markerValue(beat.raw))!
}

export function markerValue(raw: string) {
  return raw.replace(/\r\n/g, '\n').slice('<!-- beat:'.length, -4).replace(/^ /, '')
}

export function updateBeat(file: VaultFile, beat: Beat | undefined, id: string, label: string, details: string, status: string): ChapterEdit[] {
  if (!label || /[\r\n]/.test(label) || label.includes('--') || details.includes('--')) {
    throw Error('Enter a single-line label and avoid double hyphens in comments.')
  }
  const value = beat ? markerValue(beat.raw) : ''
  const fields = readAnnotation('beat', value)!
  if (beat && label === fields.label && details === fields.details && status === fields.status && id === beat.id) return []
  const next = writeAnnotation('beat', value, { ...fields, label, details, status, id })
  return putBeat(file, beat, id, next)
}

function putBeat(file: VaultFile, beat: Beat | undefined, id: string, next: string): ChapterEdit[] {
  const raw = next.startsWith('\n') ? '<!-- beat:' + next + '\n-->' : '<!-- beat: ' + next + ' -->'
  if (!beat) {
    const separator = !file.body || /(?:\r?\n){2}$/.test(file.body) ? '' : file.body.endsWith('\n') ? '\n' : '\n\n'
    const body = file.body + separator + raw + '\n'
    if (!indexBeats([{ ...file, body }]).beats.some(b => b.id === id)) {
      throw Error('Cannot append a beat here. Check for an unclosed Markdown block at the end of the chapter.')
    }
    return [{ path: file.path, before: file.body, body }]
  }
  return [{ path: file.path, before: file.body, body: file.body.slice(0, beat.from) + raw + file.body.slice(beat.to) }]
}

type Mark = { scene: number, sceneId?: string, sceneName?: string, from: number, to: number, raw: string, id: string, label: string, end: boolean }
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
    const from = block.position!.start.offset!, to = block.position!.end.offset!
    const current = scenes[scene - 1]
    const location = { from, to, scene, sceneId: current.id,
      sceneName: scenes.length > 1 || current.label ? current.name : undefined }
    const raw = file.body.slice(from, to)
    const text = raw.replace(/\r\n/g, '\n')
    const end = /^<!-- beat-end: ([\w.-]+) -->$/.exec(text)
    if (end) list.push({ ...location, raw, id: end[1], label: '', end: true })
    const match = /^<!-- beat:(?: (.+) |(\n[\s\S]+)\n)-->$/.exec(text)
    if (!match) continue
    const fields = readAnnotation('beat', match[2] ?? match[1])
    if (fields) list.push({ ...location, raw, id: fields.id ?? '', label: fields.label, end: false })
  }
  cache.set(file, list)
  return list
}

export function hasExternalBeatEnd(files: VaultFile[], path: string, id: string) {
  return files.some(file => file.path !== path && file.path.startsWith('Chapters/') &&
    file.body.includes(id) && marks(file).some(mark => mark.end && mark.id === id))
}

type Anchor = Mark & { chapter: number }
export type Beat = Anchor & { stop?: Anchor }
export function indexBeats(files: VaultFile[]) {
  const all = files.flatMap((file, chapter) => marks(file).map(mark => ({ ...mark, chapter })))
  const errors: string[] = []
  const beats: Beat[] = []
  const groups = new Map<string, Anchor[]>()
  for (const mark of all) {
    if (!mark.id) continue
    if (!groups.has(mark.id)) groups.set(mark.id, [])
    groups.get(mark.id)!.push(mark)
  }
  for (const mark of all) {
    const group = groups.get(mark.id) ?? []
    const starts = group.filter(m => !m.end)
    if (mark.end) {
      if (!starts.length) errors.push('Orphan end ' + mark.id + ' in ' + files[mark.chapter].path)
      continue
    }
    if (!mark.id) { beats.push(mark); continue }
    const ends = group.filter(m => m.end)
    if (!valid(mark.id) || starts.length !== 1 || ends.length > 1 || group[0] !== mark) {
      errors.push('Check duplicate, invalid or reversed markers for ' + mark.id + ' in ' + files[mark.chapter].path)
    } else beats.push({ ...mark, stop: ends[0] })
  }
  return { beats, errors }
}

function identified(raw: string, id: string) {
  const value = markerValue(raw)
  const fields = readAnnotation('beat', value)!
  return '<!-- beat:' + writeAnnotation('beat', value, { ...fields, id }) + '\n-->'
}

export function copyChapter(file: VaultFile) {
  const ids = new Map(marks(file).filter(m => !m.end && m.id).map(m => [m.id, crypto.randomUUID()]))
  let body = file.body
  for (const m of [...marks(file)].reverse()) {
    const id = m.id ? ids.get(m.id) : crypto.randomUUID()
    const raw = m.end ? (id ? '<!-- beat-end: ' + id + ' -->' : '') : identified(m.raw, id!)
    body = body.slice(0, m.from) + raw + body.slice(m.to)
  }
  return identifyScenes(body, true)
}

// Slice only whole standalone comments. Unchanged anchors retain their exact prose position.
export function position(files: VaultFile[], beat: Beat, id: string, start: number, end: number | null): ChapterEdit[] {
  if (!valid(id) || !files[start] || (end !== null && (!files[end] || end < start))) throw Error('Invalid beat range')
  const raw = beat.id ? beat.raw : identified(beat.raw, id)
  const edits: ChapterEdit[] = []
  files.forEach(({ path, body: before }, i) => {
    let body = before
    const stop = beat.stop
    if (stop && stop.chapter === i && end !== i) body = body.slice(0, stop.from) + body.slice(stop.to)
    if (beat.chapter === i) body = body.slice(0, beat.from) + (start === i ? raw : '') + body.slice(beat.to)
    if (start === i && beat.chapter !== i) {
      // Leave the first scene header in its required position.
      const header = /^(?:[ \t]*\r?\n)* {0,3}<!-- scene: .+? -->[ \t]*(?=\r?\n|$)/.exec(body)
      body = header ? header[0] + '\n\n' + raw + '\n\n' + body.slice(header[0].length) : raw + '\n\n' + body
    }
    if (end === i && stop?.chapter !== i) body += '\n\n<!-- beat-end: ' + id + ' -->\n'
    if (body !== before) edits.push({ path, before, body })
  })
  const updated = files.map(f => {
    const edit = edits.find(e => e.path === f.path)
    return edit ? { ...f, body: edit.body } : f
  })
  const found = indexBeats(updated).beats.find(b => b.id === id)
  if (found?.chapter !== start || (found.stop?.chapter ?? null) !== end) throw Error('Check Markdown around the destination before moving this beat.')
  return edits
}

export type DraftBeat = { id: string, beat?: Beat, chapter: number, value: string, label: string, milestone?: string }

export function prepareThread(files: VaultFile[], rows: DraftBeat[]) {
  const pending = new Map<number, ChapterEdit>()
  // Replace existing markers from the end so earlier offsets stay valid, then append in list order.
  const ordered = [...rows].sort((a, b) => (b.beat?.from ?? -1) - (a.beat?.from ?? -1))
  for (const { chapter, beat, id, value, label } of ordered) {
    if (!label.trim() || label.includes('--')) throw Error('Enter a beat label and avoid double hyphens in comments.')
    const fields = readAnnotation('beat', value)!
    if (beat?.id && value === markerValue(beat.raw) && label === fields.label) continue
    const next = writeAnnotation('beat', value, { ...fields, id, label: label.trim() })
    const file = files[chapter]
    const current = pending.get(chapter)?.body ?? file.body
    const [edit] = putBeat({ ...file, body: current }, beat, id, next)
    pending.set(chapter, { ...edit, before: file.body })
  }
  return {
    beats: rows.map(({ id, milestone }) => ({ id, milestone })),
    chapters: [...pending.values()],
  }
}
