import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { newer, parseTag } from './release-tags.mjs'

const cursor = /^<!-- reviewed-through: ([0-9a-f]{40}) -->$/m
const title = '# Threadmark release notes'

export function parseNotes(text) {
  const [header, ...parts] = text.replaceAll('\r\n', '\n').trim().split(/^## /m)
  if (header.trim() !== title || !parts[0]?.startsWith('Unreleased\n') || parts.length < 2)
    throw Error('Expected Unreleased followed by dated releases')
  const pending = parts.shift().slice('Unreleased'.length).trim()
  const releases = new Map()
  let previous
  for (const part of parts) {
    const [heading, ...lines] = part.split('\n')
    const [tag, date, ...extra] = heading.split(' - ')
    parseTag(tag)
    if (
      extra.length ||
      !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
      new Date(date).toISOString().slice(0, 10) !== date
    )
      throw Error('Invalid release heading: ' + heading)
    if (previous && !newer(previous, tag)) throw Error('Releases must be unique and newest first')
    const body = lines.join('\n').trim()
    if (!body || cursor.test(body)) throw Error('Missing reviewed notes for ' + tag)
    releases.set(tag, { date, body })
    previous = tag
  }
  return { pending, releases }
}

export function releaseNotes(text, tag) {
  const { releases } = parseNotes(text)
  if (!releases.has(tag)) throw Error('No release notes for ' + tag)
  return releases.get(tag).body
}

export async function changes(range, extra = []) {
  const { runGitCliff } = await import('git-cliff')
  const result = await runGitCliff(
    ['--config', 'cliff.toml', '--offline', '--no-exec', '--context', range, ...extra],
    { stdio: 'pipe' },
  )
  const groups = new Map()
  for (const release of JSON.parse(result.stdout)) {
    for (const commit of release.commits) {
      const group = commit.breaking ? 'Breaking changes' : commit.group
      const message = commit.message.split('\n')[0].trim()
      const items = groups.get(group) ?? []
      items.push('- ' + message)
      groups.set(group, items)
    }
  }
  return groups
}

export function draft(pending, groups) {
  const sections = pending.replace(cursor, '').trim().split(/^### /m)
  const intro = sections.shift().trim()
  const entries = new Map()
  for (const section of sections) {
    const [name, ...lines] = section.split('\n')
    if (entries.has(name)) throw Error('Duplicate section: ' + name)
    entries.set(name, lines.join('\n').trim())
  }
  for (const [name, items] of groups)
    entries.set(name, [entries.get(name), ...items].filter(Boolean).join('\n'))
  return [intro, ...Array.from(entries, ([name, body]) => '### ' + name + '\n\n' + body)]
    .filter(Boolean)
    .join('\n\n')
}

export function prepare(text, tag, body, date) {
  const { releases } = parseNotes(text)
  if (!newer(tag, releases.keys().next().value))
    throw Error('Set a new workspace version before preparing release notes')
  if (!body.trim()) throw Error('No changes to release')
  const next = text.replace(
    /## Unreleased[\s\S]*?(?=^## v\d)/m,
    () => `## Unreleased\n\n## ${tag} - ${date}\n\n${body}\n\n`,
  )
  parseNotes(next)
  return next
}

export async function unreleased(pending, latest) {
  const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim()
  if (git('rev-parse', '--is-shallow-repository') === 'true')
    throw Error('Fetch full Git history and tags first')
  const base = pending.match(cursor)?.[1] ?? latest
  git('merge-base', '--is-ancestor', base, 'HEAD')
  return draft(pending, await changes(base + '..HEAD'))
}

async function main() {
  const [mode, arg] = process.argv.slice(2)
  const text = readFileSync('CHANGELOG.md', 'utf8').replaceAll('\r\n', '\n')
  const { pending, releases } = parseNotes(text)
  const latest = releases.keys().next().value
  if (mode === '--check') return
  if (mode === '--notes') {
    if (arg !== latest || pending) throw Error('Prepare and review ' + arg + ' before publishing')
    console.log(releaseNotes(text, arg))
    return
  }
  if (!['--preview', '--prepare'].includes(mode)) throw Error('Expected --preview or --prepare')
  const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim()
  if (!git('tag', '--merged', 'HEAD', '--list', latest)) {
    if (mode === '--preview' && !pending) {
      console.log('## ' + latest + ' (awaiting tag)\n\n' + releaseNotes(text, latest))
      return
    }
    throw Error('Fetch release tag ' + latest + ' before generating notes')
  }
  const body = await unreleased(pending, latest)
  if (mode === '--preview') {
    console.log('## Unreleased\n\n' + (body || 'No user-facing changes yet.'))
    return
  }
  const tag =
    'v' + execFileSync(process.execPath, ['scripts/release-version.mjs'], { encoding: 'utf8' }).trim()
  writeFileSync('CHANGELOG.md', prepare(text, tag, body, new Date().toISOString().slice(0, 10)))
  console.log('Review CHANGELOG.md for ' + tag + ' before committing.')
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main()
