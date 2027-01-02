import { invoke } from '@tauri-apps/api/core'
import type { Document } from 'yaml'
import type { SavedProse, VaultFile } from './types/vault'

// Prose-only saves leave the original YAML bytes intact. Combined edits write
// metadata and prose atomically. Both paths use the persisted body as baseline.
export async function saveDocument(
  index: number,
  file: VaultFile,
  body: string | null,
  properties?: Document | null,
) {
  if (properties)
    return invoke<VaultFile>('save_properties', {
      index,
      body,
      frontmatter: properties.toString({ lineWidth: 0 }),
    })
  if (body === null) return file
  const saved = await invoke<SavedProse>('save_file', { index, body })
  return { ...file, ...saved }
}
