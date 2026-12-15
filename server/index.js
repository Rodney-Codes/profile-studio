import { createServer } from 'node:http'
import { fileURLToPath } from 'node:url'
import { existsSync } from 'node:fs'
import { loadEnvFile } from 'node:process'
import sirv from 'sirv'
import { serveStudioPages } from './studioPages.js'
import { createGithubRoutes } from './publishing/githubRoutes.js'
import { createCloudflareRoutes } from './publishing/cloudflareRoutes.js'

if (existsSync('.env.local')) loadEnvFile('.env.local')

const directory = fileURLToPath(new URL('../dist/', import.meta.url))
if (!existsSync(new URL('../dist/index.html', import.meta.url))) {
  console.error('Run npm run build before starting Folio Studio.')
  process.exitCode = 1
} else {
  const staticFiles = sirv(directory, { etag: true })
  const githubRoutes = createGithubRoutes(process.env)
  const cloudflareRoutes = createCloudflareRoutes(process.env)
  const port = Number(process.env.PORT || 5173)
  createServer((request, response) => {
    response.setHeader('X-Content-Type-Options', 'nosniff')
    if ((request.method === 'GET' || request.method === 'HEAD') && request.url?.split('?')[0] === '/healthz') {
      response.writeHead(204, { 'Cache-Control': 'no-store' })
      response.end()
      return
    }
    function servePage() {
      serveStudioPages(request, response, () => staticFiles(request, response, () => {
        response.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' })
        response.end('Page not found.')
      }))
    }
    void githubRoutes(request, response, () => cloudflareRoutes(request, response, servePage))
  }).listen(port, () => console.log(`Folio Studio is listening on port ${port}.`))
}
