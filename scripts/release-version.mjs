import { readFileSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'

const read = (path) => readFileSync(path, 'utf8')
const metadata = JSON.parse(execFileSync('cargo', ['metadata', '--no-deps', '--format-version', '1']))
const version = metadata.packages.find((pkg) => pkg.name === 'threadmark-core').version
if (!/^\d+\.\d+\.\d+$/.test(version)) throw Error('Expected a numeric X.Y.Z workspace version')
if (metadata.packages.find((pkg) => pkg.name === 'threadmark-cli').version !== version) {
  throw Error('The CLI must inherit the workspace version')
}
const [arg] = process.argv.slice(2)
if (arg && arg !== '--sync' && arg !== 'v' + version) {
  throw Error('Expected release tag v' + version + ', received ' + arg)
}
const changes = new Map()
for (const path of ['crates/core/LICENSE', 'crates/cli/LICENSE']) {
  if (read(path) !== read('LICENSE')) changes.set(path, read('LICENSE'))
}
function align(path, pattern) {
  const source = changes.get(path) ?? read(path)
  if (!pattern.test(source)) throw Error('Missing version in ' + path)
  const updated = source.replace(pattern, (_, prefix) => prefix + version)
  if (source !== updated) changes.set(path, updated)
}

align('crates/cli/Cargo.toml', /^(threadmark-core = \{ version = ")[^"]+/m)
align('src-tauri/Cargo.toml', /^(version = ")[^"]+/m)
for (const lock of ['Cargo.lock', 'src-tauri/Cargo.lock']) {
  align(lock, /^(name = "threadmark-core"\r?\nversion = ")[^"]+/m)
}
align('Cargo.lock', /^(name = "threadmark-cli"\r?\nversion = ")[^"]+/m)
align('src-tauri/Cargo.lock', /^(name = "threadmark-desktop"\r?\nversion = ")[^"]+/m)
if (JSON.parse(read('src-tauri/tauri.conf.json')).version !== undefined) {
  throw Error('Remove the Tauri version override so bundles inherit the desktop Cargo version')
}
if (changes.size && arg !== '--sync') {
  throw Error('Release file mismatch in ' + [...changes.keys()].join(', ') + '. Run pnpm version:sync')
}
for (const [path, contents] of changes) writeFileSync(path, contents)
console.log(version)
