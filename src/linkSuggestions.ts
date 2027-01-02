import { nameKey, sheetKind, sheetNames } from './storySheets'
import type { EditorEntity, VaultFile } from './types/vault'

type Entry = Pick<EditorEntity, 'name' | 'key' | 'kind' | 'aliases'> & { sheet?: VaultFile }

export type LinkChoice = {
  label: string
  target: string
  detail: string
  alias?: string
  aliases?: string[]
  sheet?: VaultFile
  kind: EditorEntity['kind'] | 'create' | 'link'
}

// The index omits disputed aliases. Read the sheets too, so writers can
// distinguish each owner and link directly to the intended canonical name.
export function linkCatalog(entities: EditorEntity[], files: VaultFile[]) {
  const entries = new Map<string, Entry>()
  for (const entity of entities) entries.set(entity.key, { ...entity })
  for (const sheet of files) {
    if (!sheet.path.startsWith('StoryBible/')) continue
    const [title, ...aliases] = sheetNames(sheet)
    const name = sheet.navigation.title || title
    if (!name) continue
    const key = nameKey(name)
    const entry = entries.get(key)
    entries.set(key, {
      key,
      name: entry?.name ?? name,
      sheet,
      kind: entry && entry.kind !== 'unknown' ? entry.kind : sheetKind(sheet),
      aliases: [...aliases, ...(entry?.aliases ?? [])],
    })
  }
  for (const entry of entries.values()) {
    const seen = new Set([entry.key, nameKey(entry.name)])
    entry.aliases = entry.aliases.filter((alias) => {
      const key = nameKey(alias)
      if (!key || seen.has(key) || /[[\]|#\r\n]/.test(alias)) return false
      seen.add(key)
      return true
    })
  }
  return [...entries.values()]
}

export function linkText(target: string, alias?: string) {
  return '[[' + target + (alias ? '|' + alias : '') + ']]'
}

function aliasChoice(parent: LinkChoice, alias: string): LinkChoice {
  return {
    label: alias,
    alias,
    target: parent.target,
    kind: parent.kind,
    sheet: parent.sheet,
    detail: 'Alias · ' + parent.label,
  }
}

export function expandAliases(parent: LinkChoice) {
  return [
    { ...parent, aliases: undefined },
    ...(parent.aliases ?? []).map((alias) => aliasChoice(parent, alias)),
  ]
}

export function suggestLinks(
  entries: Entry[],
  raw: string,
  mention: boolean,
  field?: 'person' | 'place' | 'all',
) {
  const query = nameKey(raw)
  // Exact matches, prefix matches, then substrings. Within each group
  // prefer a matching caption for @ and the canonical target for [[.
  const groups: LinkChoice[][] = [[], [], [], [], [], []]
  const rank = (key: string) => (key === query ? 0 : key.startsWith(query) ? 1 : 2)
  let exact = false
  for (const entry of entries) {
    const name = nameKey(entry.name)
    const matches = query ? entry.aliases.filter((alias) => nameKey(alias).includes(query)) : []
    const direct = Math.min(rank(name), rank(entry.key))
    const bestAlias = matches.reduce((best, alias) => Math.min(best, rank(nameKey(alias))), 3)
    if (direct === 0 || bestAlias === 0) exact = true
    if (
      field &&
      (entry.kind === 'unknown' || entry.name.includes('--') || (field !== 'all' && entry.kind !== field))
    )
      continue
    if (!matches.length && !name.includes(query) && !entry.key.includes(query)) continue
    const kind =
      entry.kind === 'person'
        ? 'Character'
        : entry.kind === 'object'
          ? 'Item'
          : entry.kind[0].toUpperCase() + entry.kind.slice(1)
    const available = field ? entry.aliases.filter((alias) => !alias.includes('--')) : entry.aliases
    const parent: LinkChoice = {
      label: entry.name,
      target: name === entry.key ? entry.name : entry.key,
      detail: matches.length ? kind + ' · ' + matches[0] : kind,
      aliases: available,
      sheet: entry.sheet,
      kind: entry.kind,
    }
    const priority = mention ? direct : Math.min(direct, bestAlias)
    groups[priority * 2 + 1].push(parent)
    if (mention)
      for (const alias of matches) {
        if (!field || !alias.includes('--')) groups[rank(nameKey(alias)) * 2].push(aliasChoice(parent, alias))
      }
  }
  return { items: groups.flat(), exact }
}
