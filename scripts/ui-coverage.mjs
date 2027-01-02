import { spawnSync } from 'node:child_process'
import { appendFileSync, mkdtempSync, readFileSync, readdirSync, mkdirSync } from 'node:fs'
import { resolve } from 'node:path'
import coverage from 'istanbul-lib-coverage'
import instrument from 'istanbul-lib-instrument'
import report from 'istanbul-lib-report'
import reports from 'istanbul-reports'

const output = resolve('target/pr-checklist/ui-coverage')
mkdirSync(output, { recursive: true })
const raw = mkdtempSync(resolve(output, 'run-'))
const map = coverage.createCoverageMap({})

// Include zero-hit source files even if no test imports them.
for (const name of readdirSync('src', { recursive: true })) {
  if (!/\.tsx?$/.test(name) || name.endsWith('.d.ts')) continue
  const file = resolve('src', name)
  const transform = instrument.createInstrumenter({ esModules: true, parserPlugins: ['typescript', 'jsx'] })
  transform.instrumentSync(readFileSync(file, 'utf8'), file)
  map.addFileCoverage(transform.lastFileCoverage())
}

const result = spawnSync(process.execPath, [resolve('node_modules/@playwright/test/cli.js'), 'test'], {
  env: { ...process.env, UI_COVERAGE_DIR: raw },
  stdio: 'inherit',
})
if (result.error) throw result.error
for (const file of readdirSync(raw)) {
  map.merge(JSON.parse(readFileSync(resolve(raw, file), 'utf8')))
}
const context = report.createContext({ dir: resolve(output, 'html'), coverageMap: map })
for (const format of ['text', 'html']) reports.create(format).execute(context)
const { covered, total } = map.getCoverageSummary().lines
if (process.env.GITHUB_OUTPUT) {
  appendFileSync(process.env.GITHUB_OUTPUT, `lines=${JSON.stringify({ covered, count: total })}\n`)
}
if (!total || covered * 100 < total * 85) {
  console.error(`UI line coverage below 85% (${covered}/${total})`)
  process.exitCode = 1
}
if (result.status !== 0) process.exitCode = result.status ?? 1
