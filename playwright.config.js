import { defineConfig } from '@playwright/test'
import { browserTestEnv } from './tests/browser/serverEnv.js'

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
      ...browserTestEnv(baseURL),
      PORT: '5190',
    },
  },
})
