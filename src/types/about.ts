export interface BuildInfo {
  version: string
  core: string
  built_at: string
  target: string
  profile: string
  tauri: string
}

export type Notice = 'rust' | 'frontend' | 'runtime' | 'runtime_dependencies'
