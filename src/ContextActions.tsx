import { useState, type KeyboardEvent, type MouseEvent } from 'react'
import { Menu } from '@tauri-apps/api/menu'
import { LogicalPosition } from '@tauri-apps/api/dpi'
import { Modal } from './Modal'
import { desktop } from './useCommands'
import { devicePreferences } from './devicePreferences'

export type ItemAction = { text: string; action: () => void; enabled?: boolean }
type Popup = { label: string; items: ItemAction[]; x: number; y: number }

async function popup({ items, x, y }: Popup) {
  // Tauri consumes the action handlers when it creates the menu.
  const menu = await Menu.new({ items: items.map((item) => ({ ...item })) })
  try {
    const scale = devicePreferences().zoom / 100
    await menu.popup(new LogicalPosition(x * scale, y * scale))
  } finally {
    await menu.close().catch(console.warn)
  }
}

export function useContextActions() {
  const [fallback, show] = useState<Popup>()
  function bind(label: string, items: ItemAction[]) {
    function open(event: MouseEvent | KeyboardEvent, x: number, y: number) {
      event.preventDefault()
      event.stopPropagation()
      const options = { label, items, x, y }
      if (!desktop) show(options)
      else void popup(options).catch(() => show(options))
    }
    return {
      onContextMenu(event: MouseEvent) {
        open(event, event.clientX, event.clientY)
      },
      onKeyDown(event: KeyboardEvent) {
        if (event.key !== 'ContextMenu' && !(event.shiftKey && event.key === 'F10')) return
        const rect = event.currentTarget.getBoundingClientRect()
        open(event, rect.left, rect.bottom)
      },
    }
  }
  const dialog = fallback && (
    <Modal
      id="sheet-menu"
      aria-label={'Actions for ' + fallback.label}
      style={{
        left: Math.max(4, Math.min(fallback.x, innerWidth - 210)),
        top: Math.max(4, Math.min(fallback.y, innerHeight - 50 - fallback.items.length * 34)),
      }}
      onCancel={() => show(undefined)}
      onClick={(event) => {
        if (event.target === event.currentTarget) show(undefined)
      }}
    >
      <strong>{fallback.label}</strong>
      {fallback.items.map((item) => (
        <button
          type="button"
          key={item.text}
          disabled={item.enabled === false}
          className={item.text === 'Delete…' ? 'danger' : undefined}
          onClick={() => {
            show(undefined)
            item.action()
          }}
        >
          {item.text}
        </button>
      ))}
    </Modal>
  )
  return { bind, dialog }
}
