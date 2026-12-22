import { createRoot } from 'react-dom/client'
import { App } from './App'
import '@milkdown/crepe/theme/common/prosemirror.css'
import '@milkdown/crepe/theme/common/reset.css'
import '@milkdown/crepe/theme/common/block-edit.css'
import '@milkdown/crepe/theme/common/link-tooltip.css'
import '@milkdown/crepe/theme/common/toolbar.css'
import '@milkdown/crepe/theme/frame.css'
import './style.css'

createRoot(document.getElementById('root')!).render(<App />)
