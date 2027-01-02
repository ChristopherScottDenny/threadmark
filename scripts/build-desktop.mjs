import { prepareRuntime } from './onnx-runtime.mjs'
import { execFileSync } from 'node:child_process'
import { copyFileSync } from 'node:fs'
import tauri from '@tauri-apps/cli'

// Apple Silicon needs a valid bundle signature even for local test builds.
if (process.platform === 'darwin' && !process.env.APPLE_SIGNING_IDENTITY) {
  process.env.APPLE_SIGNING_IDENTITY = '-'
}
const args = process.argv.slice(2)
if (!args.includes('--no-bundle')) {
  // Refresh the packaged build timestamp even with a warm Cargo cache.
  process.env.THREADMARK_PACKAGE_TIME = String(Math.floor(Date.now() / 1000))
  const target = args.includes('--target')
    ? args[args.indexOf('--target') + 1]
    : execFileSync('rustc', ['-vV'], { encoding: 'utf8' }).match(/host: (\S+)/)[1]
  const config = prepareRuntime(target)
  // Native installer version fields require numbers. Cargo and the asset names retain the RC.
  const version = execFileSync(process.execPath, ['scripts/release-version.mjs'], { encoding: 'utf8' }).trim()
  if (version.includes('-rc.') && /apple-darwin|windows-msvc/.test(target)) {
    config.version = version.split('-')[0]
  }
  execFileSync(process.execPath, ['scripts/notices.mjs', 'desktop', target, 'src-tauri/runtime'], {
    stdio: 'inherit',
  })
  copyFileSync('LICENSE', 'src-tauri/runtime/Threadmark-LICENSE.txt')
  // Keep Microsoft's runtime/LICENSE separate from the application's AGPL.
  Object.assign(config.bundle.resources, {
    'runtime/Threadmark-LICENSE.txt': 'licenses/Threadmark-LICENSE.txt',
    'runtime/RUST-NOTICES.txt': 'licenses/RUST-NOTICES.txt',
    '../dist/frontend-licenses.txt': 'licenses/frontend-licenses.txt',
  })
  args.push('--config', JSON.stringify(config))
}
await tauri.run(['build', ...args, '--', '--locked'], 'tauri')
