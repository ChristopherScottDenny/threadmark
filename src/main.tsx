import { createRoot } from 'react-dom/client'
import { App } from './App'
import '@milkdown/crepe/theme/common/style.css'
import '@milkdown/crepe/theme/frame.css'
import './style.css'

createRoot(document.getElementById('root')!).render(<App />)
