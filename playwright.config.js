import { defineConfig } from '@playwright/test'

const baseURL = 'http://127.0.0.1:5190'

export default defineConfig({
  testDir: './tests/browser',
  forbidOnly: Boolean(process.env.CI),
  reporter: 'list',
  use: {
    baseURL,
    browserName: 'chromium',
    trace: 'retain-on-failure',
  },
  webServer: {
    command: 'npm run build && npm start',
    url: baseURL + '/healthz',
    timeout: 120_000,
    env: {
      PORT: '5190',
      FOLIO_PUBLIC_ORIGIN: baseURL,
      VITE_GOOGLE_CLIENT_ID: 'folio-browser-test.apps.googleusercontent.com',
      GITHUB_APP_SLUG: '',
      GITHUB_APP_CLIENT_ID: '',
      GITHUB_APP_CLIENT_SECRET: '',
      CLOUDFLARE_OAUTH_CLIENT_ID: '',
      CLOUDFLARE_OAUTH_CLIENT_SECRET: '',
    },
  },
})
