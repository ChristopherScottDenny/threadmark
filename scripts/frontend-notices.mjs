// Run from the app or docs workspace after Vite emits the actual bundle inventory.
import { readFileSync, unlinkSync, writeFileSync } from 'node:fs'

const output = process.argv[2] ?? 'dist'
const inventory = output + '/frontend-licenses.json'
const dependencies = JSON.parse(readFileSync(inventory, 'utf8'))
if (!dependencies.length) throw Error('No frontend license entries generated')
const sections = dependencies.map(({ name, version, identifier, text }) => {
  if (name === '@pagefind/default-ui' && version === '1.6.0' && !text) {
    text = readFileSync(new URL('../licenses/pagefind-1.6.0.txt', import.meta.url), 'utf8')
  }
  if (!identifier || !text?.trim()) throw Error('Review missing license for ' + name + '@' + version)
  return '## ' + name + ' - ' + version + ' (' + identifier + ')\n\n' + text.trim()
})
writeFileSync(output + '/frontend-licenses.txt', sections.join('\n\n') + '\n')
unlinkSync(inventory)
