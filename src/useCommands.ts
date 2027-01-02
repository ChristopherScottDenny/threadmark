import { useEffect, useEffectEvent } from 'react'
import { listen } from '@tauri-apps/api/event'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { isTauri } from '@tauri-apps/api/core'

export const desktop = isTauri()
export const macTitlebar = desktop && /Mac/.test(navigator.platform)

const shortcuts: Record<string, string> = { s: 'save', f: 'find' }
if (desktop)
  Object.assign(shortcuts, {
    ',': 'settings',
    '[': 'back',
    ']': 'forward',
    o: 'open',
    p: 'files',
    '\\': 'explorer',
  })
const shifted: Record<string, string> = { t: 'typewriter', f: 'search', j: 'focus', d: 'theme', p: 'palette' }

if (desktop) Object.assign(shifted, { o: 'vaults', '\\': 'properties-tab', e: 'entities' })

export function useCommands(
  run: (action: string) => void,
  onClose: () => void,
  onError: (error: string) => void,
) {
  const command = useEffectEvent(run)
  const close = useEffectEvent(onClose)
  const fail = useEffectEvent(onError)
  useEffect(() => {
    function keydown(event: KeyboardEvent) {
      if (
        event.isComposing ||
        event.altKey ||
        !(event.metaKey || event.ctrlKey) ||
        document.querySelector('dialog[open]')
      )
        return
      const key = event.code === 'Backslash' ? '\\' : event.key.toLowerCase()
      const action = (event.shiftKey ? shifted : shortcuts)[key]
      if (!action) return
      event.preventDefault()
      event.stopImmediatePropagation()
      if (!event.repeat) command(action)
    }
    document.addEventListener('keydown', keydown, true)
    const subscriptions = desktop
      ? [
          listen<string>('writer-action', (event) => {
            // Some dialogs, including Explorer actions, own their state outside App.
            if (!document.querySelector('dialog[open]')) command(event.payload)
          }),
          getCurrentWindow().onCloseRequested((event) => {
            event.preventDefault()
            close()
          }),
        ]
      : []
    for (const task of subscriptions) task.catch((error) => fail(String(error)))
    return () => {
      document.removeEventListener('keydown', keydown, true)
      for (const task of subscriptions)
        void task.then(
          (unlisten) => unlisten(),
          () => {},
        )
    }
  }, [])
}
