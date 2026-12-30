import { randomUUID } from 'node:crypto'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { defineConfig } from '@playwright/test'

// Test-only fixture, never used by the dev or production entry points.
const adminCredential = 'fixture-shop-admin-credential-for-tests-only'
const port = '4181'
const baseURL = `http://127.0.0.1:${port}`
const storePath = process.env.TIGE_TEST_STORE_PATH ??= join(tmpdir(), `tige-e2e-${randomUUID()}.local`, 'state.json')

export default defineConfig({
  testDir: './tests',
  testMatch: '**/shop.e2e.ts',
  workers: 1,
  use: { baseURL },
  metadata: { adminCredential, storePath },
  webServer: {
    command: 'npm run dev',
    url: `${baseURL}/api/shop/catalog`,
    reuseExistingServer: false,
    env: {
      PORT: port,
      NODE_ENV: 'test',
      SHOP_CHECKOUT_MODES: 'demo',
      SHOP_PUBLIC_ORIGIN: baseURL,
      SHOP_ADMIN_CREDENTIAL: adminCredential,
      SHOP_STORE_PATH: storePath,
      SHOP_PHOTO_REVIEW_ENABLED: '1',
      SHOP_DEMO_PHOTO_REVIEW_ENABLED: '1',
      SHOP_TELEGRAM_BOT_TOKEN: '',
      SHOP_TELEGRAM_CHAT_ID: '',
      SHOP_RESEND_API_KEY: '',
      SHOP_MAIL_FROM: '',
      SHOP_GOOGLE_CLIENT_ID: '',
      SHOP_APPLE_CLIENT_ID: '',
      TELEGRAM_BOT_TOKEN: '',
      TELEGRAM_POLLING: 'off',
      TELEGRAM_AUTO_WEBHOOK: 'off',
    },
  },
})
