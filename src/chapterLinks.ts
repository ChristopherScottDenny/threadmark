import type { Node } from '@milkdown/kit/prose/model'
import { isSeq, parseDocument, type Document } from 'yaml'
import { scan } from './InlineLinks'
import { readAnnotation } from './annotations'
import { nameKey, sheetKind, sheetNames } from './storySheets'
import type { VaultFile } from './types/vault'
import { canEdit } from './WritingGoal'

type Field = 'characters' | 'places'
type Sheet = { name: string; field?: Field }
type Catalog = Map<string, Sheet | null>

// A shared alias is not a confirmed match. Include other sheet kinds when
// checking ambiguity, even though they don't have chapter lists.
export function chapterCatalog(files: VaultFile[]) {
  const catalog: Catalog = new Map()
  for (const file of files) {
    if (!file.path.startsWith('StoryBible/')) continue
    const yaml = parseDocument(file.frontmatter ?? '')
    const [title, ...aliases] = sheetNames(file, yaml)
    const name = file.navigation.title?.trim() || title?.trim()
    if (!name || /[[\]|#\r\n]/.test(name)) continue
    const kind = yaml.get('type') || sheetKind(file)
    const sheet: Sheet = {
      name,
      field: kind === 'person' ? 'characters' : kind === 'place' ? 'places' : undefined,
    }
    for (const key of new Set([name, ...aliases].map(nameKey))) {
      catalog.set(key, catalog.has(key) ? null : sheet)
    }
  }
  return catalog
}

const targets = new WeakMap<Node, string[]>()
function blockTargets(block: Node) {
  const cached = targets.get(block)
  if (cached) return cached
  let links: string[] = []
  if (block.isTextblock && !block.type.spec.code) links = scan(block).map((link) => link.target)
  if (block.type.name === 'scene_marker') links = references(String(block.attrs.value ?? ''))
  if (block.type.name === 'beat_marker') {
    const beat = readAnnotation('beat', String(block.attrs.value ?? ''))
    if (beat) links = [beat.label, beat.details, ...beat.characters, beat.location].flatMap(references)
  }
  targets.set(block, links)
  return links
}

function references(value: unknown) {
  if (typeof value !== 'string') return []
  return Array.from(value.matchAll(/(?<![\\!])\[\[([^[\]\n|#]+)(?:[|#][^[\]\n]*)?\]\]/g), (match) => match[1])
}

export function chapterLinks(
  doc: Node | undefined,
  yaml: Document,
  catalog: Catalog,
  sceneFields: string[] = [],
) {
  const locked = { characters: new Set<string>(), places: new Set<string>() }
  let added: Document | undefined
  if ((!doc && !sceneFields.length) || !catalog.size || !canEdit(yaml, true)) return { locked, added }
  const required = new Set<Sheet>()
  function include(target: string) {
    const sheet = catalog.get(nameKey(target))
    if (sheet?.field) required.add(sheet)
  }
  sceneFields.flatMap(references).forEach(include)
  doc?.descendants((block) => {
    if (!block.isTextblock && !block.isLeaf) return true
    blockTargets(block).forEach(include)
    return false
  })
  // Never use the lists themselves as evidence, or entries would lock forever.
  for (const field of ['pov', 'location', 'summary']) references(yaml.get(field)).forEach(include)
  for (const field of ['characters', 'places'] as const) {
    const existing = yaml.get(field)
    const items = isSeq(existing)
      ? existing.items.map((_, i) => existing.get(i))
      : existing == null
        ? []
        : [existing]
    if (items.some((value) => typeof value !== 'string')) continue
    const missing = new Set([...required].filter((sheet) => sheet.field === field))
    for (const item of items as string[]) {
      const target = item.trim().startsWith('[[') ? references(item)[0] : item
      const sheet = target && catalog.get(nameKey(target))
      if (sheet && sheet.field === field && required.has(sheet)) {
        locked[field].add(item)
        missing.delete(sheet)
      }
    }
    if (!missing.size) continue
    added ??= yaml.clone()
    const list = added.get(field)
    const values = [...missing].map((sheet) => '[[' + sheet.name + ']]')
    values.forEach((value) => locked[field].add(value))
    if (isSeq(list)) {
      // Keep any unfinished, manually typed pill at the end.
      list.items.unshift(...values.map((value) => added!.createNode(value)))
    } else added.set(field, added.createNode([...values, ...items]))
  }
  return { locked, added }
}
