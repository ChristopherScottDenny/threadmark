import { parseDocument, isSeq, type Document } from 'yaml'
import type { VaultFile } from './types/vault'

export function sheetKind(file: VaultFile) {
  if (file.path.startsWith('StoryBible/Items/')) return 'object'
  return file.path.startsWith('StoryBible/Places/') ? 'place' : 'person'
}

export const nameKey = (name: string) => name.normalize().trim().replace(/\s+/g, ' ').toLowerCase()

export function sheetNames(file: VaultFile, doc: Document = parseDocument(file.frontmatter ?? '')) {
  const fallback = file.path.split('/').pop()!.replace(/\.md$/i, '').replace(/[-_]/g, ' ')
  const aliases = doc.get('aliases')
  return [
    String(doc.get('title') || fallback),
    ...(isSeq(aliases) ? aliases.items.map((_, i) => String(aliases.get(i) ?? '')) : []),
  ].filter((name) => name.trim())
}

export function collisions(files: VaultFile[], file: VaultFile, doc: Document) {
  const names = new Set(sheetNames(file, doc).map(nameKey))
  return files.filter(
    (other) =>
      other.path !== file.path &&
      other.path.startsWith('StoryBible/') &&
      sheetNames(other).some((name) => names.has(nameKey(name))),
  )
}
