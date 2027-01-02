import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { parseNotes, prepare, unreleased } from './changelog.mjs'
import { nextCandidate, newer } from './release-tags.mjs'

const version = process.argv[2]
const tags = execFileSync('git', ['tag', '--list'], { encoding: 'utf8' }).trim().split('\n')
const tag = nextCandidate(version, tags)
const target = 'v' + version
const read = (path) => readFileSync(path, 'utf8').replaceAll('\r\n', '\n')
const check = (...args) =>
  execFileSync(process.execPath, ['scripts/release-version.mjs', ...args], { encoding: 'utf8' }).trim()
if (newer('v' + check(), target)) throw Error('Target precedes the workspace version')

const history = read('CHANGELOG.md')
const { pending, releases } = parseNotes(history)
const latest = releases.keys().next().value
const date = new Date().toISOString().slice(0, 10)
const warning = '**' + tag + ' is a release candidate for testing. Back up your vault before trying it.**\n\n'
let notes
if (latest === target && !pending) {
  // A stable release PR has already prepared the notes. Relabel only this snapshot.
  notes = history.replace(
    '## ' + target + ' - ' + releases.get(target).date,
    '## ' + tag + ' - ' + date + '\n\n' + warning.trim(),
  )
} else {
  if (!tags.includes(latest)) throw Error('Expected the latest release tag ' + latest)
  const body = await unreleased(pending, latest)
  if (!body) throw Error('No changes to release')
  notes = prepare(history, tag, warning + body, date)
}
parseNotes(notes)
writeFileSync(
  'Cargo.toml',
  read('Cargo.toml').replace(/^version = "[^"]+"$/m, 'version = "' + tag.slice(1) + '"'),
)
check('--sync')
check(tag)
writeFileSync('CHANGELOG.md', notes)
console.log(tag)
