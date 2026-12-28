import { expect, test as base } from '@playwright/test'

export const samplePhoto = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAE0lEQVR4nGOQlPz/nwEEQAwQBgAwRgaRuDjn9AAAAABJRU5ErkJggg==',
  'base64',
)

export const exampleProfile = {
  name: 'Dana Test',
  email: 'dana@example.test',
  phone: '5550100',
  linkedin: 'https://www.linkedin.com/in/dana-test/',
  blocks: [
    { id: 'summary', level: 1, heading: 'Summary', body: 'I help teams ship better products.', fields: [], format: 'paragraph' },
    { id: 'tools', level: 1, heading: 'Technical Skills', body: 'SQL, Python, Tableau', fields: [], format: 'paragraph' },
    { id: 'work', level: 1, heading: 'WORK', body: '', fields: [], format: 'paragraph' },
    { id: 'role', level: 2, heading: 'Product Analyst', body: 'Improved onboarding.', fields: [], format: 'round' },
    { id: 'portfolio', level: 1, heading: 'Projects', body: '', fields: [], format: 'paragraph' },
    { id: 'project-a', level: 2, heading: 'Reporting dashboard', body: 'A case study.', fields: [], format: 'paragraph' },
    { id: 'project-b', level: 2, heading: 'Research brief', body: 'A second case study.', fields: [], format: 'paragraph' },
  ],
}

function makeRecord(key, data) {
  return { id: key, version: '1', modifiedTime: '2024-01-01T00:00:00Z', data }
}

export const test = base.extend({
  drive: [async ({ context, baseURL }, use) => {
    const files = new Map()
    let namedResponses
    let uploadFailure
    const uploads = []
    await context.addInitScript(() => {
      window.google = { accounts: { oauth2: {
        hasGrantedAllScopes: () => true,
        initTokenClient: ({ callback }) => ({
          requestAccessToken: () => callback({ access_token: 'test-token', expires_in: 3600 }),
        }),
      } } }
    })
    await context.route('**/*', async route => {
      const request = route.request()
      const url = new URL(request.url())
      if (url.origin === baseURL) return route.fallback()
      if (url.origin === 'https://cdn.tailwindcss.com') {
        return route.fulfill({ contentType: 'text/javascript', body: 'window.tailwind = {}' })
      }
      if (url.origin === 'https://images.example.test') {
        return route.fulfill({ contentType: 'image/png', body: samplePhoto })
      }
      if (url.origin !== 'https://www.googleapis.com') return route.abort()

      const headers = { 'access-control-allow-origin': baseURL, 'access-control-expose-headers': 'etag' }
      const method = request.method()
      if (method === 'OPTIONS') {
        return route.fulfill({
          status: 204,
          headers: {
            ...headers,
            'access-control-allow-methods': 'GET, POST, PATCH',
            'access-control-allow-headers': 'authorization, content-type, if-match',
          },
        })
      }
      const json = (data, status = 200, etag) => route.fulfill({
        status, json: data, headers: { ...headers, ...(etag && { etag }) },
      })
      if (request.headers().authorization !== 'Bearer test-token') return json({}, 401)
      if (url.pathname === '/drive/v3/about') {
        return json({ user: { permissionId: 'test-account', displayName: 'Test account' } })
      }
      const named = namedResponses?.(url, method)
      if (named) return json(named.body, named.status)
      if (url.pathname === '/drive/v3/files' && method === 'GET') {
        const key = /key='folio' and value='([^']+)'/.exec(url.searchParams.get('q') ?? '')?.[1]
        const file = key === 'folder' ? makeRecord(key) : files.get(key)
        if (!file) return json({ files: [] })
        const { id, version, modifiedTime } = file
        return json({ files: [{ id, version, modifiedTime }] })
      }
      if (url.pathname.startsWith('/drive/v3/files/') && method === 'GET') {
        const file = files.get(url.pathname.split('/').at(-1))
        if (!file) return json({}, 404)
        if (Buffer.isBuffer(file.data)) {
          return route.fulfill({ contentType: 'image/webp', headers, body: file.data })
        }
        return json(file.data, 200, '"' + file.version + '"')
      }
      if (url.pathname.startsWith('/upload/drive/v3/files') && ['POST', 'PATCH'].includes(method)) {
        const boundary = request.headers()['content-type'].split('boundary=')[1]
        const parts = request.postDataBuffer().toString('latin1').split('--' + boundary)
        const content = part => Buffer.from(part.slice(part.indexOf('\r\n\r\n') + 4, -2), 'latin1')
        const metadata = JSON.parse(content(parts[1]).toString('utf8'))
        const key = metadata.appProperties?.folio ?? url.pathname.split('/').at(-1)
        const prior = files.get(key)
        const expected = request.headers()['if-match']
        uploads.push({ key, expected })
        if (expected && expected !== '"' + prior?.version + '"') return json({}, 412)
        if (uploadFailure === 'lost') return route.abort()
        if (uploadFailure) return json({}, uploadFailure)
        const body = content(parts[2])
        const data = parts[2].startsWith('\r\nContent-Type: application/json') ? JSON.parse(body.toString('utf8')) : body
        const file = { ...makeRecord(key, data), version: String(Number(prior?.version ?? 0) + 1), modifiedTime: new Date().toISOString() }
        files.set(key, file)
        return json({ id: file.id, version: file.version }, 200, '"' + file.version + '"')
      }
      return json({ error: 'Unexpected Drive request' }, 500)
    })
    await use({
      seed(key, data) {
        files.set(key, { ...makeRecord(key, data), version: String(Number(files.get(key)?.version ?? 0) + 1) })
      },
      data(key) { return files.get(key)?.data },
      named(respond) { namedResponses = respond },
      failUpload(status) { uploadFailure = status },
      uploads,
    })
  }, { auto: true }],
})

export async function signIn(page, path = '/resume') {
  await page.goto(path)
  await page.getByRole('button', { name: 'Continue with Google' }).click()
  await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible()
}

export { expect }
