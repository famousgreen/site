import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/inter'
import '@fontsource-variable/cormorant-garamond'
import '@fontsource-variable/cormorant-garamond/wght-italic.css'
import Shop from './Shop'
import './shop.css'

createRoot(document.getElementById('root')!).render(<StrictMode><Shop /></StrictMode>)
