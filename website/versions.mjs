import { execFileSync } from 'node:child_process'
import { readdirSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const git = (...args) => execFileSync('git', ['-C', '..', ...args], { maxBuffer: 32 << 20 })
const tags = git('tag', '--sort=-version:refname').toString().split('\n')
const versions = []
for (const tag of tags) {
  const minor = /^(v\d+\.\d+)\.\d+$/.exec(tag)?.[1]
  if (!minor || versions.some((v) => v.name === minor)) continue
  versions.push({ name: minor, path: versions.length ? minor : '', ref: tag })
}
versions.push({ name: 'Next', path: versions.length ? 'next' : '', ref: process.env.DOCS_NEXT_REF })
// Older tags have a single writing guide. Keep their navigation and URLs intact.
for (const version of versions) {
  const files = version.ref
    ? git('ls-tree', '-r', '--name-only', version.ref + ':docs')
        .toString()
        .split('\n')
    : readdirSync('../docs', { recursive: true })
  version.guides = files.filter((file) => /^guides\/[^/]+\.md$/.test(file))
}
const temp = mkdtempSync('.docs-')
try {
  for (const version of versions) {
    const { path, ref } = version
    const source = join(temp, version.name)
    const out = join('dist', path)
    const base = path ? '/threadmark/' + path : '/threadmark'
    mkdirSync(source + '/screenshots', { recursive: true })
    const read = (file) => (ref ? git('show', ref + ':docs/' + file) : readFileSync('../docs/' + file))
    // v0.4.0 predates dated release sections. Use its corrected entry from the maintained history.
    const historyRef = version.name === 'Next' || ref === 'v0.4.0' ? process.env.DOCS_NEXT_REF : ref
    const history = historyRef
      ? git('show', historyRef + ':CHANGELOG.md').toString()
      : readFileSync('../CHANGELOG.md', 'utf8')
    const start =
      version.name === 'Next' ? history.indexOf('## Unreleased') : history.indexOf('## ' + ref + ' - ')
    if (start < 0) throw Error('Missing changelog for ' + version.name)
    writeFileSync(join(source, 'CHANGELOG.md'), history.slice(start))
    mkdirSync(join(source, 'guides'))
    if (version.guides.length) {
      writeFileSync(join(source, 'guides.json'), read('guides.json'))
    }
    // Pre-guide tags lack the installation and removal pages added by the hotfix.
    const files = new Set([
      'INDEX.md',
      'CLI.md',
      'WRITING.md',
      'SCHEMA.md',
      'UNINSTALL.md',
      'guides/install.md',
      ...version.guides,
    ])
    for (const file of files) {
      const shared = !version.guides.length && ['UNINSTALL.md', 'guides/install.md'].includes(file)
      const load = shared ? (name) => readFileSync('../docs/' + name) : read
      let content = load(file).toString()
      if (file === 'INDEX.md' && !version.guides.length) {
        // Keep the tagged guide links and put the shared hero above the download.
        const home = readFileSync('../docs/INDEX.md', 'utf8')
        const hero = home.split('\n---\n')[0]
        const download = home.slice(home.indexOf('## Download Threadmark'), home.indexOf('[Get started]'))
        const links = content.slice(content.indexOf('## Get started'))
        content = [
          hero,
          '---',
          '',
          download + '[Installation instructions](/threadmark/guides/install/)',
          '',
          links,
        ].join('\n')
      }
      const markdown = content
        .replace(/\]\((?:https:\/\/christopherscottdenny\.github\.io)?\/threadmark\//g, '](' + base + '/')
        .replace(
          /\]\((CLI|SCHEMA|guides\/[a-z-]+)\.md(?=#|\))/g,
          (_, slug) => '](' + base + '/' + slug.toLowerCase() + '/',
        )
      writeFileSync(join(source, file), markdown)
      for (const [, image] of markdown.matchAll(/!\[[^\]]*\]\(\.\.?\/(screenshots\/[\w.-]+)\)/g)) {
        writeFileSync(join(source, image), load(image))
      }
    }
    const env = {
      ...process.env,
      DOCS_SOURCE: source,
      DOCS_BASE: base,
      DOCS_VERSION: version.name,
      DOCS_VERSIONS: JSON.stringify(versions),
    }
    execFileSync(process.execPath, ['node_modules/astro/bin/astro.mjs', 'build', '--outDir', out], {
      env,
      stdio: 'inherit',
    })
    execFileSync(process.execPath, ['../scripts/frontend-notices.mjs', out], { stdio: 'inherit' })
  }
} finally {
  rmSync(temp, { recursive: true, force: true })
}
