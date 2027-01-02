/** Version and build details displayed in About. */
export interface BuildInfo {
  version: string
  core: string
  built_at: string
  target: string
  profile: string
  tauri: string
}

/** License notice bundle requested by the desktop app. */
export type Notice = 'rust' | 'frontend' | 'runtime' | 'runtime_dependencies'
