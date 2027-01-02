import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, renameSync, readFileSync, writeFileSync, copyFileSync } from 'node:fs'
import { unzipSync } from 'fflate'

const targets = {
  'aarch64-apple-darwin': ['osx-arm64', 'libonnxruntime.dylib'],
  'x86_64-apple-darwin': ['osx-x64', 'libonnxruntime.dylib'],
  'x86_64-pc-windows-msvc': ['win-x64', 'onnxruntime.dll'],
  'x86_64-unknown-linux-gnu': ['linux-x64', 'libonnxruntime.so'],
  'aarch64-unknown-linux-gnu': ['linux-arm64', 'libonnxruntime.so'],
}

export function prepareRuntime(
  target = execFileSync('rustc', ['-vV'], { encoding: 'utf8' }).match(/host: (\S+)/)[1],
) {
  const platform = targets[target]
  if (!platform) throw new Error('No packaged ONNX Runtime for ' + target)
  const [rid, name] = platform
  const dir = 'src-tauri/runtime'
  mkdirSync(dir, { recursive: true })
  const archive = dir + '/onnxruntime-1.20.1.zip'
  const source = existsSync(archive) ? archive : archive + '.partial'
  if (source !== archive) {
    execFileSync(
      'curl',
      [
        '--fail',
        '--location',
        '--retry',
        '2',
        'https://api.nuget.org/v3-flatcontainer/microsoft.ml.onnxruntime/1.20.1/microsoft.ml.onnxruntime.1.20.1.nupkg',
        '-o',
        source,
      ],
      { stdio: 'inherit' },
    )
  }
  const data = readFileSync(source)
  if (
    createHash('sha256').update(data).digest('hex') !==
    '9c32108e9a1c78b090a95c2a219f244dd5f067d4caf68fb0f967103f3f20839c'
  ) {
    throw new Error('Invalid ONNX Runtime package checksum. Remove ' + archive + ' and retry.')
  }
  if (source !== archive) renameSync(source, archive)
  const library = 'runtimes/' + rid + '/native/' + name
  const entries = unzipSync(data, {
    filter: (entry) => [library, 'LICENSE', 'ThirdPartyNotices.txt'].includes(entry.name),
  })
  writeFileSync(dir + '/' + name, entries[library], { mode: 0o755 })
  const resources = {}
  for (const file of ['LICENSE', 'ThirdPartyNotices.txt', 'THIRD_PARTY_NOTICES.md']) {
    if (entries[file]) writeFileSync(dir + '/' + file, entries[file])
    else copyFileSync(file, dir + '/' + file)
    resources['runtime/' + file] = 'runtime/' + file
  }
  // Tauri signs nested macOS libraries in Frameworks before signing the app.
  const bundle = { resources }
  if (rid.startsWith('osx')) bundle.macOS = { frameworks: ['runtime/' + name] }
  else resources['runtime/' + name] = 'runtime/' + name
  return { bundle }
}

if (process.argv.includes('--prepare-runtime')) {
  try {
    prepareRuntime()
  } catch (error) {
    console.warn('Desktop dev will use dictionary extraction if ONNX Runtime is missing.', error.message)
  }
}
