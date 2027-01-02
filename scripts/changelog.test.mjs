import { notify } from './release-email.mjs'
import assert from 'node:assert/strict'
import test from 'node:test'
import { newer, nextCandidate, parseTag } from './release-tags.mjs'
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

await test('candidate numbers advance numerically per target and ignore unrelated tags', () => {
  const tags = ['v0.4.0', 'v0.5.0-rc.9', 'v0.5.0-rc.2', 'v0.6.0-rc.24', 'other']
  assert.equal(nextCandidate('0.5.0', tags), 'v0.5.0-rc.10')
  assert.equal(nextCandidate('0.5.1', tags), 'v0.5.1-rc.1')
  assert.throws(() => nextCandidate('0.4.0', tags))
  assert.throws(() => nextCandidate('0.3.9', tags))
  for (const invalid of ['v0.5.0', '0.5', '0.05.0', '0.5.0-rc.1', '0.5.0\nfoo=bar'])
    assert.throws(() => nextCandidate(invalid, tags))
  for (const suffix of ['-rc.0', '-rc.01', '-rc', '-beta.1']) assert.throws(() => parseTag('v0.5.0' + suffix))
})

await test('candidate notes are extractable and sort before the matching stable version', () => {
  const tag = 'v0.10.0-rc.10'
  assert.ok(newer(tag, 'v0.10.0-rc.9'))
  assert.ok(newer('v0.10.0', tag))
  assert.ok(!newer(tag, 'v0.10.0'))
  const snapshot = prepare(sample, tag, 'Candidate notes', '2027-01-02')
  assert.equal(releaseNotes(snapshot, tag), 'Candidate notes')
  assert.throws(() => releaseNotes(snapshot, 'v0.10.0'))
  assert.throws(() => prepare(snapshot, 'v0.10.0-rc.9', 'Older', '2027-01-02'))
})

await test('only stable tag pushes queue an announcement and retries reuse its identity', async () => {
  const env = {
    GITHUB_REPOSITORY: 'ChristopherScottDenny/threadmark',
    GITHUB_REF_TYPE: 'tag',
    GITHUB_REF_NAME: 'v0.10.0',
    GITHUB_EVENT_NAME: 'push',
    BUTTONDOWN_API_KEY: 'mock',
  }
  const history = prepare(sample, env.GITHUB_REF_NAME, 'Latest changes', '2027-01-01')
  const requests = []
  const send = async (url, options) => {
    assert.equal(url, 'https://api.buttondown.com/v1/emails')
    requests.push(options)
    return Response.json({ status: 'about_to_send' })
  }
  for (const override of [
    { GITHUB_EVENT_NAME: 'workflow_dispatch' },
    { GITHUB_REF_NAME: 'v0.10.0-rc.1' },
    { GITHUB_REF_TYPE: 'branch' },
    { BUTTONDOWN_API_KEY: '' },
    { GITHUB_REPOSITORY: 'another/fork' },
  ])
    await notify({ ...env, ...override }, history, send)
  await assert.rejects(notify(env, sample, send))
  assert.equal(requests.length, 0)
  await notify(env, history, send)
  await notify(env, history, send)
  const [first, second] = requests
  assert.equal(first.headers['X-Idempotency-Key'], second.headers['X-Idempotency-Key'])
  const email = JSON.parse(first.body)
  assert.equal(email.slug, 'threadmark-v0-10-0')
  assert.equal(email.status, 'about_to_send')
  assert.match(email.body, /Latest changes/)
  assert.doesNotMatch(email.body, /Original release/)
  await assert.rejects(
    notify(env, history, async () => new Response(null, { status: 400 })),
    /HTTP 400/,
  )
})
