import { desktopView } from './desktopView'
import '@fontsource-variable/inter/wght.css'
import '@fontsource-variable/inter/wght-italic.css'
import '@fontsource-variable/literata/wght.css'
import '@fontsource-variable/literata/wght-italic.css'
import '@fontsource-variable/lora/wght.css'
import '@fontsource-variable/lora/wght-italic.css'
import '@fontsource-variable/jetbrains-mono/wght.css'
import '@fontsource-variable/jetbrains-mono/wght-italic.css'
import { createRoot } from 'react-dom/client'
import { loadWritingFonts } from './Appearance'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { isTauri } from '@tauri-apps/api/core'
import { DetachedTimeline } from './TimelineWindow'
import { App } from './App'
import '@milkdown/crepe/theme/common/prosemirror.css'
import '@milkdown/crepe/theme/common/reset.css'
import '@milkdown/crepe/theme/common/block-edit.css'
import '@milkdown/crepe/theme/common/link-tooltip.css'
import '@milkdown/crepe/theme/common/toolbar.css'
import '@milkdown/crepe/theme/frame.css'
import './style.css'

void loadWritingFonts().then(() => {
  const label = isTauri() ? getCurrentWindow().label : ''
  const detached = label.startsWith('timeline-')
  if (isTauri()) desktopView(detached)
  document.body.classList.toggle('detached-timeline', detached)
  createRoot(document.getElementById('root')!).render(detached ? <DetachedTimeline label={label} /> : <App />)
})
