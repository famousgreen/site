import path from 'node:path'
import { fileURLToPath } from 'node:url'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vite'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

// https://vite.dev/config/
const siteOrigin = (process.env.SITE_ORIGIN || process.env.VITE_SITE_ORIGIN || 'https://paris-photographer.apps.grok.bot').replace(/\/$/, '')

export default defineConfig({
  base: process.env.GITHUB_PAGES === 'true' ? '/site/' : '/',
  define: {
    'import.meta.env.VITE_SITE_ORIGIN': JSON.stringify(siteOrigin),
  },
  build: {
    rolldownOptions: {
      input: {
        portfolio: path.resolve(__dirname, 'index.html'),
        ...(process.env.GITHUB_PAGES === 'true' ? {} : {
          fleurs: path.resolve(__dirname, 'fleurs/index.html'),
          atelier: path.resolve(__dirname, 'adminsssss/index.html'),
        }),
      },
    },
  },
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
})
