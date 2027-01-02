import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { parseNotes } from './changelog.mjs'
import { parseTag } from './release-tags.mjs'

export function announcement(tag, notes) {
  if (parseTag(tag).rc !== null) throw Error('Stable releases only')
  const subject = 'Threadmark ' + tag + ' is available'
  const url = 'https://github.com/ChristopherScottDenny/threadmark/releases/tag/' + tag
  const body = [
    '[Download Threadmark ' + tag + '](' + url + ') for macOS, Windows or Linux.',
    notes,
    '[Full release and downloads](' +
      url +
      ') · [Writer’s guide](https://christopherscottdenny.github.io/threadmark/)',
  ].join('\n\n')
  return { subject, body, slug: 'threadmark-' + tag.replaceAll('.', '-'), status: 'about_to_send' }
}

export async function notify(env, history, request = fetch) {
  const { GITHUB_REF_NAME: tag, BUTTONDOWN_API_KEY: key } = env
  if (
    env.GITHUB_EVENT_NAME !== 'push' ||
    env.GITHUB_REF_TYPE !== 'tag' ||
    env.GITHUB_REPOSITORY !== 'ChristopherScottDenny/threadmark' ||
    parseTag(tag).rc !== null
  )
    return 'Skipped outside a stable tag push.'
  if (!key) return '::warning::No BUTTONDOWN_API_KEY configured. Email skipped.'
  const { pending, releases } = parseNotes(history)
  if (pending || releases.keys().next().value !== tag) throw Error('Expected reviewed notes for ' + tag)
  const email = announcement(tag, releases.get(tag).body)
  const response = await request('https://api.buttondown.com/v1/emails', {
    method: 'POST',
    redirect: 'error',
    signal: AbortSignal.timeout(30000),
    headers: {
      Authorization: 'Token ' + key,
      'Content-Type': 'application/json',
      'X-Buttondown-Live-Dangerously': 'true',
      'X-Idempotency-Key': createHash('sha256').update(email.slug).digest('hex'),
    },
    body: JSON.stringify(email),
  })
  if (!response.ok)
    throw Error(
      'Buttondown HTTP ' + response.status + '. Check the email slug and delivery status before retrying.',
    )
  const { status } = await response.json()
  if (!['about_to_send', 'sent', 'sending'].includes(status)) throw Error('Check email status in Buttondown')
  return 'Buttondown accepted ' + email.slug
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const history = readFileSync('CHANGELOG.md', 'utf8')
  if (process.argv[2] === '--send') console.log(await notify(process.env, history))
  else {
    const { releases } = parseNotes(history)
    const tag = process.argv[2] ?? releases.keys().next().value
    if (!releases.has(tag)) throw Error('No release notes for ' + tag)
    const email = announcement(tag, releases.get(tag).body)
    console.log(email.subject + '\n\n' + email.body)
  }
}
