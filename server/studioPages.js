import { editorPaths, portfolioPreviewPath, privacyPolicyPath, resumeExportPath } from '../src/studioPaths.js'

const pages = new Map([
  [editorPaths.resume, '/index.html'],
  [editorPaths.portfolio, '/index.html'],
  [portfolioPreviewPath, '/pages/portfolio-preview.html'],
  ['/portfolio-preview.html', '/pages/portfolio-preview.html'],
  [resumeExportPath, '/pages/resume-export.html'],
  [privacyPolicyPath, '/pages/privacy.html'],
])

export function serveStudioPages(request, response, next) {
  if (request.method === 'GET' || request.method === 'HEAD') {
    const [path] = request.url.split('?', 1)
    const page = pages.get(path.replace(/\/$/, ''))
    if (page) request.url = page + request.url.slice(path.length)
  }
  next()
}
