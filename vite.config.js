import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'
import { fileURLToPath } from 'node:url'
import siteExportRuntime from './siteExportRuntime.js'
import { githubRoutesPlugin } from './githubRoutes.js'

// https://vite.dev/config/
export default defineConfig(({ mode }) => ({
  plugins: [react(), siteExportRuntime(), githubRoutesPlugin({ ...loadEnv(mode, process.cwd(), ''), ...process.env })],
  build: {
    rolldownOptions: {
      input: {
        studio: fileURLToPath(new URL('./index.html', import.meta.url)),
        portfolio: fileURLToPath(new URL('./portfolio-preview.html', import.meta.url)),
        resume: fileURLToPath(new URL('./resume-export.html', import.meta.url)),
      },
    },
  },
}))
