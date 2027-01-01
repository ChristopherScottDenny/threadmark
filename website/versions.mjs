import { execFileSync } from 'node:child_process';
import { readdirSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const git = (...args) => execFileSync('git', ['-C', '..', ...args], { maxBuffer: 32 << 20 });
const tags = git('tag', '--sort=-version:refname').toString().split('\n');
const versions = [];
for (const tag of tags) {
  const minor = /^(v\d+\.\d+)\.\d+$/.exec(tag)?.[1];
  if (!minor || versions.some(v => v.name === minor)) continue;
  versions.push({ name: minor, path: versions.length ? minor : '', ref: tag });
}
versions.push({ name: 'Next', path: versions.length ? 'next' : '', ref: process.env.DOCS_NEXT_REF });
// Older tags have a single writing guide. Keep their navigation and URLs intact.
for (const version of versions) {
  const files = version.ref
    ? git('ls-tree', '-r', '--name-only', version.ref + ':docs').toString().split('\n')
    : readdirSync('../docs', { recursive: true });
  version.guides = files.filter(file => /^guides\/[^/]+\.md$/.test(file));
}
const temp = mkdtempSync('.docs-');
try {
  for (const version of versions) {
    const { path, ref } = version;
    const source = join(temp, version.name);
    const out = join('dist', path);
    const base = path ? '/threadmark/' + path : '/threadmark';
    mkdirSync(source + '/screenshots', { recursive: true });
    const read = file => ref ? git('show', ref + ':docs/' + file) : readFileSync('../docs/' + file);
    if (version.guides.length) {
      mkdirSync(join(source, 'guides'));
      writeFileSync(join(source, 'guides.json'), read('guides.json'));
    }
    for (const file of ['INDEX.md', 'CLI.md', 'WRITING.md', 'SCHEMA.md', ...version.guides]) {
      const markdown = read(file).toString()
        .replace(/\]\((?:https:\/\/christopherscottdenny\.github\.io)?\/threadmark\//g, '](' + base + '/')
        .replace(/\]\((CLI|SCHEMA|guides\/[a-z-]+)\.md(?=#|\))/g,
          (_, slug) => '](' + base + '/' + slug.toLowerCase() + '/');
      writeFileSync(join(source, file), markdown);
      for (const [, image] of markdown.matchAll(/!\[[^\]]*\]\(\.\.?\/(screenshots\/[\w.-]+)\)/g)) {
        writeFileSync(join(source, image), read(image));
      }
    }
    const env = { ...process.env, DOCS_SOURCE: source, DOCS_BASE: base,
      DOCS_VERSION: version.name, DOCS_VERSIONS: JSON.stringify(versions) };
    execFileSync(process.execPath, ['node_modules/astro/bin/astro.mjs', 'build', '--outDir', out], { env, stdio: 'inherit' });
    execFileSync(process.execPath, ['../scripts/frontend-notices.mjs', out], { stdio: 'inherit' });
  }
} finally {
  rmSync(temp, { recursive: true, force: true });
}
