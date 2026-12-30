import path from 'node:path'
import { fileURLToPath } from 'node:url'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vite'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

// https://vite.dev/config/
const siteOrigin = (process.env.SITE_ORIGIN || process.env.VITE_SITE_ORIGIN || 'https://paris-photographer.apps.grok.bot').replace(/\/$/, '')

export default defineConfig(({ mode }) => ({
  base: mode !== 'tige-hosted' && process.env.GITHUB_PAGES === 'true' ? '/site/' : '/',
  publicDir: mode === 'tige-hosted' ? false : 'public',
  define: {
    'import.meta.env.VITE_SITE_ORIGIN': JSON.stringify(siteOrigin),
    'import.meta.env.TIGE_HOSTED_DEMO': JSON.stringify(mode === 'tige-hosted'),
  },
  build: {
    rolldownOptions: {
      input: mode === 'tige-hosted' ? { fleurs: path.resolve(__dirname, 'fleurs/index.html') } : {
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
}))
