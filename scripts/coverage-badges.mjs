import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const [, , input, output] = process.argv
const { commit, run, ...counts } = JSON.parse(readFileSync(input, 'utf8'))
if (!/^[0-9a-f]{40}$/.test(commit) || !/^[1-9][0-9]*$/.test(run)) throw Error('Invalid CI metadata')

const components = { core: 'Core + CLI coverage', desktop: 'Desktop coverage', ui: 'UI coverage' }
const summary = { commit, run }
mkdirSync(output, { recursive: true })
for (const [key, label] of Object.entries(components)) {
  const { covered, count } = counts[key] ?? {}
  if (
    !Number.isSafeInteger(covered) ||
    !Number.isSafeInteger(count) ||
    count < 1 ||
    covered < 0 ||
    covered > count
  )
    throw Error('Invalid line counts for ' + key)
  summary[key] = { covered, count }
  const value = ((100 * covered) / count).toFixed(1) + '%'
  const width = label.length * 7 + 14
  const color = covered * 100 >= count * 85 ? '#227844' : '#b33b28'
  const title = `${label}: ${value} (${covered}/${count})`
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width + 55}" height="20" role="img" aria-label="${title}">
  <title>${title}</title>
  <clipPath id="badge"><rect width="100%" height="20" rx="3"/></clipPath>
  <g clip-path="url(#badge)">
    <rect width="${width}" height="20" fill="#555"/>
    <rect x="${width}" width="55" height="20" fill="${color}"/>
  </g>
  <g fill="white" text-anchor="middle" font-family="Verdana, sans-serif" font-size="11">
    <text x="${width / 2}" y="14">${label}</text>
    <text x="${width + 27.5}" y="14">${value}</text>
  </g>
</svg>\n`
  writeFileSync(join(output, key + '.svg'), svg)
}
writeFileSync(join(output, 'coverage.json'), JSON.stringify(summary, null, 2) + '\n')
