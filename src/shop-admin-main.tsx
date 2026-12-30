import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/inter'
import '@fontsource-variable/cormorant-garamond'
import ShopAdmin from './ShopAdmin'

createRoot(document.getElementById('root')!).render(<StrictMode><ShopAdmin /></StrictMode>)
