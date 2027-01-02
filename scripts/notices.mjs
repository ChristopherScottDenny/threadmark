// Generate offline notices from the locked production graph of one release target.
import { execFileSync, spawnSync } from 'node:child_process'
import { readFileSync, readdirSync, mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

const [product, target, out] = process.argv.slice(2)
if (!['desktop', 'cli'].includes(product) || !target || !out) {
  throw Error('Usage: node scripts/notices.mjs desktop|cli TARGET OUTPUT_DIRECTORY')
}
const manifest = product === 'desktop' ? 'src-tauri/Cargo.toml' : 'crates/cli/Cargo.toml'
// Proc macros run on the build host even when cross-compiling.
const host = execFileSync('rustc', ['-vV'], { encoding: 'utf8' }).match(/host: (\S+)/)[1]
const metadata = JSON.parse(
  execFileSync(
    'cargo',
    [
      'metadata',
      '--locked',
      '--format-version',
      '1',
      '--manifest-path',
      manifest,
      '--filter-platform',
      target,
      '--filter-platform',
      host,
    ],
    { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 },
  ),
)
// Cargo metadata also resolves features enabled only by tests.
const included = new Set(
  execFileSync(
    'cargo',
    [
      'tree',
      '--color',
      'never',
      '--locked',
      '--manifest-path',
      manifest,
      '--target',
      target,
      '--edges',
      'normal',
      '--prefix',
      'none',
      '--format',
      '{p}',
    ],
    { encoding: 'utf8' },
  )
    .trim()
    .split(/\r?\n/)
    .map((line) => line.replace(/ \(.*$/, '')),
)
const read = (path) => readFileSync(path, 'utf8').replaceAll('\r\n', '\n').trim()
const revision =
  process.env.GITHUB_SHA || spawnSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).stdout?.trim()
const repo = process.env.GITHUB_REPOSITORY || 'ChristopherScottDenny/threadmark'
const source = 'https://github.com/' + repo + (revision ? '/tree/' + revision : '')
const index = [
  'Threadmark ' + product + ' for ' + target + ' — AGPL-3.0-only, without warranty.',
  'Threadmark source, build instructions and dependency lockfiles: ' + source,
  'Rust dependencies and source archives (may include unused components):',
]
const texts = new Map()
function add(text) {
  if (!text) throw Error('Empty license text')
  if (!texts.has(text)) texts.set(text, texts.size + 1)
  return texts.get(text)
}

// Some crates omit the license from the published archive. See licenses/README.md.
const supplements = new Map([
  ['alloc-stdlib-0.3.0', 'alloc-stdlib-0.3.0'],
  ['dlopen2_derive-0.4.3', 'dlopen2-0.8.2'],
  ['dlopen2-0.8.2', 'dlopen2-0.8.2'],
  ['roman-numerals-rs-3.1.0', 'roman-numerals-rs-3.1.0'],
  ['number_prefix-0.4.0', 'number_prefix-0.4.0'],
  ['webview2-com-0.39.1', 'webview2-com-0.39.1'],
  ['webview2-com-macros-0.8.1', 'webview2-com-0.39.1'],
  ['webview2-com-sys-0.39.1', 'webview2-com-0.39.1'],
  ...['objc2-0.6.5', 'objc2-foundation-0.3.2', 'objc2-encode-4.1.0', 'block2-0.6.2'].map((name) => [
    name,
    'objc2-0.6.5',
  ]),
])
function collect(dir, refs, prefix = '') {
  for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) =>
    a.name.localeCompare(b.name),
  )) {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) collect(path, refs, prefix + entry.name + '/')
    else if (
      /^(licen[sc]es?|copying|copyright|notice|authors)([._-]|$)/i.test(entry.name) &&
      !/\.(rs|c|h|js|py|toml|json)$/i.test(entry.name)
    ) {
      refs.push(prefix + entry.name + ' [' + add(read(path)) + ']')
    }
  }
}

// Accept only reviewed package names at exact Git revisions.
const harperRepo = 'https://github.com/Automattic/harper'
const harperRev = '4814e421be2165b1704c7fc77445247496aaeb53'
const citationbergRepo = 'https://github.com/typst/citationberg'
const citationbergRev = 'ffb668014966f7c70cfdbb9ae1588b6b5f4d9ea4'
for (const pkg of metadata.packages) {
  if (!included.delete(pkg.name + ' v' + pkg.version)) continue
  // The local Burn interface is Threadmark code. Its upstream dependencies
  // still receive their own notices below.
  const localBurn =
    pkg.name === 'burn' &&
    pkg.version === '0.19.1' &&
    pkg.manifest_path === join(process.cwd(), 'patches', 'burn', 'Cargo.toml')
  if (!pkg.source && (pkg.name.startsWith('threadmark-') || localBurn)) continue
  const harper =
    ['harper-core', 'harper-brill', 'harper-pos-utils'].includes(pkg.name) &&
    pkg.source === 'git+' + harperRepo + '?rev=' + harperRev + '#' + harperRev
  const citationberg =
    pkg.name === 'citationberg' &&
    pkg.source === 'git+' + citationbergRepo + '?rev=' + citationbergRev + '#' + citationbergRev
  if (!harper && !citationberg && pkg.source !== 'registry+https://github.com/rust-lang/crates.io-index') {
    throw Error('Review source and notices for ' + pkg.id)
  }
  const key = pkg.name + '-' + pkg.version
  const refs = []
  collect(dirname(pkg.manifest_path), refs)
  if (harper) refs.push('LICENSE [' + add(read(join(dirname(pkg.manifest_path), '..', 'LICENSE'))) + ']')
  if (supplements.has(key))
    refs.push('upstream [' + add(read('licenses/' + supplements.get(key) + '.txt')) + ']')
  // Older crates use / for OR. Only match a standalone Apache option.
  if (pkg.license?.split(/ OR |\//).includes('Apache-2.0')) {
    refs.push('Apache-2.0 [' + add(read('licenses/Apache-2.0.txt')) + ']')
  }
  if (pkg.license === 'MPL-2.0') refs.push('MPL-2.0 in THIRD_PARTY_NOTICES.md')
  if (pkg.name === 'webview2-com-sys') {
    if (pkg.version !== '0.39.1') throw Error('Verify the WebView2 SDK version and update its notices')
    refs.push('Microsoft WebView2 SDK 1.0.3800.47 [' + add(read('licenses/WebView2-1.0.3800.47.txt')) + ']')
  }
  if (!refs.some((ref) => !/^(authors|notice)/i.test(ref)) || !pkg.license)
    throw Error('Review missing license for ' + key)
  const archive = harper
    ? harperRepo + '/archive/' + harperRev + '.tar.gz'
    : citationberg
      ? citationbergRepo + '/archive/' + citationbergRev + '.tar.gz'
      : 'https://crates.io/api/v1/crates/' + pkg.name + '/' + pkg.version + '/download'
  index.push('', key + ' (' + pkg.license + ')', archive, ...refs)
}
if (included.size) throw Error('Missing Cargo metadata for ' + [...included].join(', '))
index.push(
  '',
  'Native components',
  'SQLite (public domain): https://sqlite.org/copyright.html',
  'For libgit2 and its linking exception see libgit2/COPYING under libgit2-sys.',
  'For zlib see src/zlib/LICENSE under libz-sys.',
)
for (const [text, id] of texts) index.push('', '===== [' + id + '] =====', '', text)
mkdirSync(out, { recursive: true })
writeFileSync(join(out, 'RUST-NOTICES.txt'), index.join('\n') + '\n')
