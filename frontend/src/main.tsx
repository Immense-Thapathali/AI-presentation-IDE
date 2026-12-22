import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource/inter/latin-400.css'
import '@fontsource/inter/latin-500.css'
import '@fontsource/inter/latin-700.css'
import '@fontsource/jetbrains-mono/latin-400.css'
import './styles/tokens.css'
import './styles/app.css'

const savedTheme = localStorage.getItem('slideforge.theme')
if (savedTheme === 'light' || savedTheme === 'dark')
  document.documentElement.dataset.theme = savedTheme
else
  document.documentElement.dataset.theme = matchMedia(
    '(prefers-color-scheme: light)',
  ).matches
    ? 'light'
    : 'dark'
import App from './App.tsx'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
