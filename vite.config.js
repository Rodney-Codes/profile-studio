import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'
import { fileURLToPath } from 'node:url'
import siteExportRuntime from './build/siteExportRuntime.js'
import { serveStudioPages } from './server/studioPages.js'
import { githubRoutesPlugin } from './server/publishing/githubRoutes.js'
import { cloudflareRoutesPlugin } from './server/publishing/cloudflareRoutes.js'

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const env = { ...loadEnv(mode, process.cwd(), ''), ...process.env }
  return {
    plugins: [
      react(), siteExportRuntime(), githubRoutesPlugin(env), cloudflareRoutesPlugin(env),
      {
        name: 'studio-pages',
        configureServer(server) { server.middlewares.use(serveStudioPages) },
        configurePreviewServer(server) { server.middlewares.use(serveStudioPages) },
      },
    ],
    build: {
      rolldownOptions: {
        input: {
          studio: fileURLToPath(new URL('./index.html', import.meta.url)),
          portfolio: fileURLToPath(new URL('./pages/portfolio-preview.html', import.meta.url)),
          resume: fileURLToPath(new URL('./pages/resume-export.html', import.meta.url)),
          privacy: fileURLToPath(new URL('./pages/privacy.html', import.meta.url)),
        },
      },
    },
  }
})
