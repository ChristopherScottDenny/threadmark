import assert from 'node:assert/strict'
import test from 'node:test'
import { platforms } from './src/downloads.ts'

const mac = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)'
const win = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)'
const linux = 'Mozilla/5.0 (X11; Linux x86_64)'

for (const [userAgent, architecture, labels] of [
  [mac, 'arm', ['Mac (Apple silicon)']],
  [mac, 'x86', ['Mac (Intel)']],
  [mac, undefined, ['Mac (Apple silicon)', 'Mac (Intel)']],
  [win, undefined, ['Windows (x64)']],
  [linux, undefined, ['Linux (x64)']],
  [linux, 'arm', []],
  [win, 'arm', []],
  ['Linux aarch64', undefined, []],
  ['Linux x86_64 Android', undefined, []],
  ['Unknown', undefined, []],
]) {
  await test(`${String(userAgent)} with architecture ${String(architecture)}`, async () => {
    const userAgentData = architecture && {
      getHighEntropyValues: async () => ({ architecture, bitness: '64' }),
    }
    const matches = await platforms({ userAgent, userAgentData, maxTouchPoints: 0 })
    assert.deepEqual(
      matches.map((match) => match.label),
      labels,
    )
  })
}

await test('iPad in desktop mode keeps the releases link', async () => {
  assert.deepEqual(await platforms({ userAgent: mac, maxTouchPoints: 5 }), [])
})

await test('blocked hints leave both Mac choices available', async () => {
  const matches = await platforms({
    userAgent: mac,
    maxTouchPoints: 0,
    userAgentData: {
      getHighEntropyValues: async () => {
        throw new Error('Denied')
      },
    },
  })
  assert.equal(matches.length, 2)
})
