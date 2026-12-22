import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource/inter/latin-400.css'
import '@fontsource/inter/latin-500.css'
import '@fontsource/inter/latin-700.css'
import '@fontsource/jetbrains-mono/latin-400.css'
import './styles/tokens.css'
import './styles/app.css'

const savedTheme = localStorage.getItem('slideforge.theme')
document.documentElement.dataset.theme =
  savedTheme === 'paper' || savedTheme === 'graphite'
    ? savedTheme
    : savedTheme === 'light'
      ? 'paper'
      : savedTheme === 'dark'
        ? 'graphite'
        : matchMedia('(prefers-color-scheme: light)').matches
          ? 'paper'
          : 'graphite'
import App from './App.tsx'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
