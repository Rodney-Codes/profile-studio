import { readFile } from 'node:fs/promises'
import { strFromU8, unzipSync } from 'fflate'
import { storeInlineRun } from '../../src/resumeText.js'
import { test, expect, signIn, exampleProfile } from './workspace.js'

test.beforeEach(async ({ drive }) => {
  drive.seed('resume-portfolio-blank', { schema: 1, profile: exampleProfile })
})

async function openPublisher(page) {
  await signIn(page, '/portfolio')
  await page.getByRole('button', { name: 'Publish Portfolio Website' }).click()
  return page.getByRole('dialog', { name: 'Publish Portfolio Website' })
}

test('Cloudflare manual publishing exports a static site ZIP with an optional PDF', async ({ page, context, drive }) => {
  const summary = exampleProfile.blocks[0]
  const profile = { ...exampleProfile, blocks: [{ ...summary, body: storeInlineRun(summary.body, 7) }, ...exampleProfile.blocks.slice(1)] }
  drive.seed('resume-portfolio-blank', { schema: 1, profile })
  const dialog = await openPublisher(page)
  await dialog.getByRole('combobox', { name: 'Destination' }).selectOption('cloudflare')
  await expect(dialog.getByRole('combobox', { name: 'Publish method' })).toHaveValue('manual')
  await dialog.getByRole('combobox', { name: 'Resume for visitors' }).selectOption('pdf')
  await dialog.getByLabel('Resume PDF', { exact: true }).setInputFiles({
    name: 'resume.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.7\n%%EOF'),
  })
  const download = page.waitForEvent('download')
  await dialog.getByRole('button', { name: /Download .*ZIP/ }).click()
  const file = await download
  const assets = unzipSync(await readFile(await file.path()))
  expect(Object.keys(assets).sort()).toEqual(['index.html', 'portfolio.css', 'portfolio.js', 'resume.pdf'])
  expect(strFromU8(assets['index.html'])).toContain(exampleProfile.name)
  expect(strFromU8(assets['index.html'])).toContain('Download Resume PDF')
  expect(strFromU8(assets['index.html'])).not.toContain('Preview only')
  expect(strFromU8(assets['resume.pdf'])).toMatch(/^%PDF-/)

  const visitor = await context.newPage()
  const types = { 'index.html': 'text/html', 'portfolio.css': 'text/css', 'portfolio.js': 'text/javascript', 'resume.pdf': 'application/pdf' }
  await visitor.route('**/generated/*', async route => {
    const name = new URL(route.request().url()).pathname.split('/').at(-1)
    await route.fulfill({ contentType: types[name], body: Buffer.from(assets[name]) })
  })
  await visitor.goto('/generated/index.html')
  await expect(visitor.getByRole('link', { name: 'Download Resume PDF' })).toHaveAttribute('href', './resume.pdf')
  await expect(visitor.locator('#intro strong em u')).toHaveText(summary.body)
  await expect(visitor.getByRole('button', { name: 'Continue with Google' })).toHaveCount(0)
})

for (const provider of ['github', 'cloudflare']) {
  test(provider + ' direct publishing submits a site and shows the live URL', async ({ page }) => {
    const isGithub = provider === 'github'
    const siteName = 'portfolio-regression'
    const url = isGithub ? 'https://test.github.io/' + siteName + '/' : 'https://' + siteName + '.pages.dev'
    const account = 'a'.repeat(32)
    const deployment = isGithub
      ? { repo: siteName, sha: 'd'.repeat(40), repositoryUrl: 'https://github.com/test/' + siteName }
      : { account, project: siteName, id: '12345678-1234-1234-1234-123456789abc', url }
    await page.route('**/api/' + provider + '/session', route => route.fulfill({
      json: isGithub
        ? { enabled: true, installed: true, login: 'test' }
        : { enabled: true, accounts: [{ id: account, name: 'Test account' }] },
    }))
    await page.route('**/api/' + provider + '/status?*', route => route.fulfill({ json: { state: 'live', url } }))
    await page.route('**/api/' + provider + '/publish', route => route.fulfill({ json: deployment }))
    const dialog = await openPublisher(page)
    await dialog.getByRole('combobox', { name: 'Destination' }).selectOption(provider)
    await dialog.getByRole('textbox', { name: isGithub ? /Portfolio repository name/ : /Portfolio project name/ }).fill(siteName)
    const publishing = page.waitForRequest(request => request.url().endsWith('/api/' + provider + '/publish'))
    await dialog.getByRole('button', { name: isGithub ? 'Publish to GitHub Pages' : 'Publish to Cloudflare Pages' }).click()
    const { files, ...destination } = (await publishing).postDataJSON()
    expect(destination).toEqual(isGithub ? { repo: siteName } : { account, project: siteName })
    expect(Object.keys(files).sort()).toEqual(['index.html', 'portfolio.css', 'portfolio.js'])
    expect(Buffer.from(files['index.html'], 'base64').toString()).toContain(exampleProfile.name)
    await expect(dialog.getByRole('link', { name: /Open website/ })).toHaveAttribute('href', url, { timeout: 10_000 })
    await page.reload()
    await page.getByRole('button', { name: 'Publish Portfolio Website' }).click()
    await dialog.getByRole('combobox', { name: 'Destination' }).selectOption(provider)
    await expect(dialog.getByRole('textbox', { name: isGithub ? /Portfolio repository name/ : /Portfolio project name/ })).toHaveValue(siteName)
  })
}

test('production routes serve the editor, portfolio preview and publishing APIs', async ({ request }, testInfo) => {
  test.skip(testInfo.config.metadata.developmentServer === true, 'Requires the built Node server.')
  for (const [path, match] of [
    ['/resume', /id="root"/],
    ['/portfolio', /id="root"/],
    ['/portfolio/preview', /id="app"/],
  ]) {
    const response = await request.get(path)
    expect(response.status(), path).toBe(200)
    expect(await response.text()).toMatch(match)
  }
  expect((await request.get('/healthz')).status()).toBe(204)
  expect((await request.get('/missing-route')).status()).toBe(404)
  expect((await request.get('/resume-export.html')).status()).toBe(404)
  for (const provider of ['github', 'cloudflare']) {
    const session = await request.get('/api/' + provider + '/session')
    expect(session.ok()).toBe(true)
    expect(await session.json()).toMatchObject({ enabled: false })
  }
})
