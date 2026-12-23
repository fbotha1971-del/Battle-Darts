import { createRoot } from 'react-dom/client'
import '@fontsource/saira-stencil-one/latin-400.css'
import '@fontsource/barlow/latin-400.css'
import '@fontsource/barlow/latin-600.css'
import '@fontsource/barlow/latin-700.css'
import './styles.css'
import { App } from './App.tsx'
import { watchForUpdates } from './update.ts'

watchForUpdates()
createRoot(document.getElementById('root')!).render(<App />)
