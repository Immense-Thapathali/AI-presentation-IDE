import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource/inter/latin-400.css'
import '@fontsource/inter/latin-500.css'
import '@fontsource/inter/latin-600.css'
import '@fontsource/inter/latin-700.css'
import '@fontsource/jetbrains-mono/latin-400.css'
import '@fontsource/jetbrains-mono/latin-500.css'
import './styles/tokens.css'
import './styles/app.css'
import {
  applySettingsToDocument,
  settingsStore,
} from './features/commands/settingsStore'

import App from './App.tsx'

applySettingsToDocument(settingsStore.get())
settingsStore.subscribe((settings) => applySettingsToDocument(settings))
matchMedia('(prefers-color-scheme: light)').addEventListener('change', () => {
  if (settingsStore.get().theme === 'system')
    applySettingsToDocument(settingsStore.get())
})

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
