import { prepareRuntime } from './onnx-runtime.mjs'
import tauri from '@tauri-apps/cli'

// Apple Silicon needs a valid bundle signature even for local test builds.
if (process.platform === 'darwin' && !process.env.APPLE_SIGNING_IDENTITY) {
  process.env.APPLE_SIGNING_IDENTITY = '-'
}
const args = process.argv.slice(2)
if (!args.includes('--no-bundle')) {
  const target = args.includes('--target') ? args[args.indexOf('--target') + 1] : undefined
  args.push('--config', JSON.stringify(prepareRuntime(target)))
}
await tauri.run(['build', ...args, '--', '--locked'], 'tauri')
