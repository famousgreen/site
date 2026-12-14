import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import PortfolioApp from './PortfolioApp.tsx'
import { detectLanguage } from './i18n'

document.documentElement.lang = detectLanguage()
document.getElementById('pre-rendered')?.remove()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <PortfolioApp />
  </StrictMode>,
)
