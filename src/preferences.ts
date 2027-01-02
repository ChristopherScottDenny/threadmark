import { jsonObject } from './jsonObject'
import { useLayoutEffect, useSyncExternalStore } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { desktop } from './useCommands'
import { liveKey, settingsChanged } from './liveAnalysis'
import { refreshProofing } from './proofing'
import type { Edit, Scope, Snapshot } from './types/preferences'

export const fontNames = {
  Serif: 'Literata',
  Lora: 'Lora',
  'Sans serif': 'Inter',
  Monospace: 'JetBrains Mono',
}
const marker = 'threadmark.tomlImported'
function legacyPreferences() {
  const read = (key: string) => localStorage.getItem('threadmark.' + key) ?? undefined
  const mode = read('explorer.visible')
  const theme = read('themeChoice')
  const typography = jsonObject(read('typography'))
  return {
    appearance: {
      theme: (!theme || theme === 'default') && read('theme') === 'dark' ? 'dark' : theme,
      font: fontNames[typography?.family as keyof typeof fontNames],
      font_size: typography?.size,
      line_height: typography?.height,
      line_width: typography?.width,
    },
    writing: {
      typewriter: read('typewriter') === undefined ? undefined : read('typewriter') === 'true',
      focus_highlight: read('highlight'),
    },
    proofreading: { language: localStorage.getItem('proofing') || undefined },
    analysis: {
      delay_ms: localStorage.getItem(liveKey) === null ? undefined : Number(localStorage.getItem(liveKey)),
    },
    layout: {
      explorer_width: Number(read('explorer.width')) || undefined,
      explorer: mode === 'true' ? 'expanded' : mode === 'false' ? 'hidden' : mode,
    },
  }
}

const legacy = desktop && !localStorage.getItem(marker) ? legacyPreferences() : {}
let state: { data?: Snapshot; error?: string; vaultKey?: string } = {}
const listeners = new Set<() => void>()
function subscribe(fn: () => void) {
  listeners.add(fn)
  return () => {
    listeners.delete(fn)
  }
}
export function usePreferences() {
  return useSyncExternalStore(subscribe, () => state)
}

function publish(next: typeof state) {
  if (JSON.stringify(state) === JSON.stringify(next)) return
  state = next
  const prefs = next.data?.effective
  if (prefs) {
    // The editor plugins also run in the browser and read from this local mirror.
    const language = prefs.proofreading.language === 'off' ? '' : prefs.proofreading.language
    if (localStorage.getItem('proofing') !== language) {
      localStorage.setItem('proofing', language)
      refreshProofing()
    }
    if (Number(localStorage.getItem(liveKey) ?? 1000) !== prefs.analysis.delay_ms) {
      localStorage.setItem(liveKey, String(prefs.analysis.delay_ms))
      window.dispatchEvent(new Event(settingsChanged))
    }
  }
  listeners.forEach((fn) => fn())
}

let queue = Promise.resolve()
let imported = false
let generation = 0
function request(edit?: Edit, scope: Scope = 'application') {
  const current = generation
  const { vaultKey } = state
  queue = queue.then(async () => {
    if (!edit && current !== generation) return
    try {
      const data = await invoke<Snapshot>('preferences', {
        vaultKey,
        edit,
        scope,
        legacy: imported ? undefined : legacy,
      })
      if (!data?.effective) return
      imported = true
      localStorage.setItem(marker, 'true')
      if (current === generation) publish({ data, vaultKey })
    } catch (reason) {
      if (current === generation) publish({ ...state, error: String(reason) })
    }
  })
}

export function savePreference(edit: Edit, scope?: Scope) {
  if (desktop && state.data) request(edit, scope)
}
export async function openPreferences(vaultKey?: string) {
  try {
    await invoke('open_preferences', { vaultKey })
  } catch (reason) {
    publish({ ...state, error: String(reason) })
  }
}

export function usePreferenceFiles(vaultKey?: string) {
  useLayoutEffect(() => {
    if (!desktop) return
    generation++
    const app = state.data?.application
    publish({ vaultKey, data: app && { application: app, effective: app, overrides: {} } })
    const reload = () => request()
    reload()
    const timer = window.setInterval(reload, 2500)
    window.addEventListener('focus', reload)
    return () => {
      generation++
      clearInterval(timer)
      window.removeEventListener('focus', reload)
    }
  }, [vaultKey])
  return usePreferences()
}
