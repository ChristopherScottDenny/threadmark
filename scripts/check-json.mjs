import { readFileSync } from 'node:fs'
import Ajv from 'ajv'
import addFormats from 'ajv-formats'

const read = (path) => JSON.parse(readFileSync(path, 'utf8'))
// The Tauri schema escapes colons in a filename pattern, which JS only accepts without the u flag.
const ajv = new Ajv({ allErrors: true, unicodeRegExp: false })
addFormats(ajv)
for (const bits of [8, 32]) {
  ajv.addFormat('uint' + bits, {
    type: 'number',
    validate: (value) => Number.isInteger(value) && value >= 0 && value < 2 ** bits,
  })
}
const text = { type: 'string', minLength: 1 }
function validate(path, schema) {
  const data = read(path)
  if (!ajv.validate(schema, data)) throw Error(path + ' ' + ajv.errorsText(ajv.errors))
  return data
}

validate('src-tauri/tauri.conf.json', read('node_modules/@tauri-apps/cli/config.schema.json'))
const commands = validate('src/desktopCommands.json', {
  type: 'array',
  minItems: 1,
  items: {
    type: 'object',
    required: ['group', 'id', 'label'],
    additionalProperties: false,
    properties: {
      group: text,
      id: text,
      label: text,
      key: text,
      scope: { enum: ['vault', 'file', 'chapter', 'sheet', 'split', 'zoomIn', 'zoomOut', 'zoomReset'] },
    },
  },
})
if (new Set(commands.map((command) => command.id)).size !== commands.length)
  throw Error('Duplicate desktop command ID')

validate('docs/guides.json', {
  type: 'array',
  minItems: 1,
  items: {
    type: 'object',
    required: ['label', 'items'],
    additionalProperties: false,
    properties: {
      label: text,
      collapsed: { type: 'boolean' },
      items: {
        type: 'array',
        minItems: 1,
        items: {
          anyOf: [
            text,
            {
              type: 'object',
              required: ['slug', 'label'],
              additionalProperties: false,
              properties: { slug: text, label: text },
            },
          ],
        },
      },
    },
  },
})
