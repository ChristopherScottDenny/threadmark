import { availableMonitors, getCurrentWindow } from '@tauri-apps/api/window'
import { PhysicalPosition, PhysicalSize } from '@tauri-apps/api/dpi'
import { getCurrentWebview } from '@tauri-apps/api/webview'
import { devicePreferences, subscribeDevice } from './devicePreferences'
import { jsonObject } from './jsonObject'

const key = 'threadmark.mainWindow'
async function rememberWindow() {
  const main = getCurrentWindow()
  const { x, y, width, height } = jsonObject(localStorage.getItem(key))
  if (
    devicePreferences().windowBounds &&
    typeof x === 'number' &&
    typeof y === 'number' &&
    typeof width === 'number' &&
    typeof height === 'number' &&
    [x, y, width, height].every(Number.isSafeInteger) &&
    width >= 420 &&
    height >= 240
  ) {
    const screens = await availableMonitors()
    const screen = screens.find(
      ({ position: p, size: s }) =>
        x >= p.x && y >= p.y && x + 100 <= p.x + s.width && y + 64 <= p.y + s.height,
    )
    if (screen) {
      const { size, position } = screen.workArea
      const w = Math.min(width, size.width)
      const h = Math.min(height, size.height)
      await main.setSize(new PhysicalSize(w, h))
      await main.setPosition(
        new PhysicalPosition(
          Math.max(position.x, Math.min(x, position.x + size.width - w)),
          Math.max(position.y, Math.min(y, position.y + size.height - h)),
        ),
      )
    }
  }
  let revision = 0
  async function save(id: number) {
    if (
      !devicePreferences().windowBounds ||
      (await main.isMinimized()) ||
      (await main.isMaximized()) ||
      (await main.isFullscreen())
    )
      return
    const [pos, size] = await Promise.all([main.outerPosition(), main.innerSize()])
    if (id === revision && devicePreferences().windowBounds)
      localStorage.setItem(
        key,
        JSON.stringify({ x: pos.x, y: pos.y, width: size.width, height: size.height }),
      )
  }
  let timer = 0
  function schedule() {
    const id = ++revision
    clearTimeout(timer)
    timer = window.setTimeout(() => void save(id).catch(console.warn), 150)
  }
  let enabled = devicePreferences().windowBounds
  subscribeDevice(() => {
    if (enabled === devicePreferences().windowBounds) return
    enabled = !enabled
    if (enabled) schedule()
    else localStorage.removeItem(key)
  })
  await Promise.all([main.onMoved(schedule), main.onResized(schedule)])
}
export function desktopView(detached: boolean) {
  let current = 100
  async function zoom() {
    const next = devicePreferences().zoom
    if (next === current) return
    current = next
    await getCurrentWebview().setZoom(next / 100)
  }
  const apply = () => void zoom().catch(console.warn)
  apply()
  subscribeDevice(apply)
  if (!detached) void rememberWindow().catch(console.warn)
}
