import { defineConfig } from '@playwright/test'
import productionConfig from './playwright.config.js'

const baseURL = process.env.FOLIO_BROWSER_TEST_URL
if (process.env.CI || !baseURL) throw new Error('Run development browser checks with npm run test:browser:dev outside CI.')

export default defineConfig({
  ...productionConfig,
  webServer: undefined,
  metadata: { developmentServer: true },
  use: { ...productionConfig.use, baseURL },
})
