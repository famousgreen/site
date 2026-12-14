import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: './tests',
  testMatch: '**/*.spec.ts',
  testIgnore: ['**/portfolio.spec.ts', '**/sections.spec.ts', '**/layout.spec.ts'],
  webServer: {
    command: 'node node_modules/tsx/dist/cli.mjs server/index.ts',
    url: 'http://127.0.0.1:4173/api/health',
    reuseExistingServer: true,
    timeout: 60_000,
  },
})
