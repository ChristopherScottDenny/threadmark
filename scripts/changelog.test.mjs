import assert from 'node:assert/strict'
import test from 'node:test'
import { changes, draft, parseNotes, prepare, releaseNotes } from './changelog.mjs'

const sample =
  '# Threadmark release notes\n\n## Unreleased\n\n### Added\n\n- Reviewed note.\n\n## v0.9.0 - 2026-12-29\n\n- Original release.\n'

await test('git-cliff groups conventional subjects, keeps breaking changes and filters maintenance', async () => {
  const subjects = [
    'feat(editor): Add bookmarks',
    'fix: Restore selection',
    'perf: Load chapters faster',
    'docs: Explain imports',
    'security: Update parser',
    'feat(cli): List chapters',
    'chore!: Retire legacy settings',
    'fix: Change defaults\n\nBREAKING CHANGE: Update preferences',
    'chore: Update tooling',
    'test(ui): Cover navigation',
    'ci: Build packages',
    'Merge pull request #5',
    'Legacy title',
  ]
  const groups = await changes(
    'HEAD..HEAD',
    subjects.flatMap((subject) => ['--with-commit', subject]),
  )
  assert.deepEqual(Object.fromEntries(groups), {
    Added: ['- Add bookmarks'],
    Fixed: ['- Restore selection'],
    Performance: ['- Load chapters faster'],
    Documentation: ['- Explain imports'],
    Security: ['- Update parser'],
    CLI: ['- List chapters'],
    'Breaking changes': ['- Retire legacy settings', '- Change defaults'],
    Changed: ['- Legacy title'],
  })
})

await test('preparation keeps editorial changes, preserves history and consumes the backfill marker', () => {
  const marker = '<!-- reviewed-through: ' + 'a'.repeat(40) + ' -->'
  const input = sample.replace('### Added', marker + '\n\n### Added')
  const { pending } = parseNotes(input)
  const body = draft(
    pending,
    new Map([
      ['Added', ['- Add another chapter.']],
      ['Fixed', ['- Restore titles.']],
    ]),
  )
  assert.equal(
    body,
    '### Added\n\n- Reviewed note.\n- Add another chapter.\n\n### Fixed\n\n- Restore titles.',
  )
  const prepared = prepare(input, 'v0.10.0', body, '2027-01-01')
  assert.equal(parseNotes(prepared).pending, '')
  assert.equal(releaseNotes(prepared, 'v0.10.0'), body)
  assert.equal(releaseNotes(prepared, 'v0.9.0'), '- Original release.')
  assert.throws(() => prepare(prepared, 'v0.10.0', body, '2027-01-01'))
  assert.throws(() => releaseNotes(prepared, 'v0.10.1'))
})

await test('rejects malformed, empty, duplicated and out-of-order releases', () => {
  for (const bad of ['v0.9.0 - 2026-02-30', 'v0.9 - 2027-01-01', 'v0.9.0 (unreleased)']) {
    assert.throws(() => parseNotes(sample.replace('v0.9.0 - 2026-12-29', bad)))
  }
  for (const tag of ['v0.9.0', 'v0.10.0'])
    assert.throws(() => parseNotes(sample + '\n## ' + tag + ' - 2027-01-01\n\n- More.'))
  assert.throws(() => parseNotes(sample.replace('- Original release.', '')))
  assert.throws(() => prepare(sample, 'v0.10.0', '', '2027-01-01'))
})
