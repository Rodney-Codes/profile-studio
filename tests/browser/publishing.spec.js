import { readFile } from 'node:fs/promises'
import { strFromU8, unzipSync } from 'fflate'
import { storeInlineRun } from '../../src/resumeText.js'
import { test, expect, signIn, exampleProfile } from './workspace.js'

const linkedIntro = 'LINKED_INTRO café'
const customHeadline = 'CUSTOM_HEADLINE </script><span>literal</span>'
const selectedImage = 'https://images.example.test/selected-portrait.png'
const inactiveValues = [
  'INACTIVE_INTRO_OVERRIDE',
  'UNSELECTED_HEADLINE_SOURCE',
  'UNSELECTED_PHOTO_CUTOUT',
  'PRIVATE_RESUME_DETAIL',
  'EDITOR_ONLY_VALUE',
  'REJECTED_PROJECT_LINK',
  'HIDDEN_CONTACT_VALUE',
  'HIDDEN_ABOUT_VALUE',
  'LEGACY_EXPERIENCE_OVERRIDE',
  'UNDECLARED_BADGE_VALUE',
]
const summary = exampleProfile.blocks[0]
const publicOutputProfile = {
  ...exampleProfile,
  name: 'Fixture <Portfolio> & Co',
  details: [{ id: 'private-detail', value: 'PRIVATE_RESUME_DETAIL', url: '' }],
  draftEditorState: 'EDITOR_ONLY_VALUE',
  blocks: [
    { ...summary, body: storeInlineRun(linkedIntro, 7) },
    ...exampleProfile.blocks.slice(1).map(block => block.id === 'role'
      ? { ...block, fields: [{ id: 'company', value: 'Fixture Works', slot: 0 }] }
      : block.id === 'project-a' ? { ...block, url: 'ftp://assets.example.test/REJECTED_PROJECT_LINK' }
      : block.id === 'project-b' ? { ...block, url: 'https://projects.example.test/accepted' }
      : block),
    { id: 'unused', level: 1, heading: 'Private notes', body: 'UNSELECTED_HEADLINE_SOURCE', fields: [], format: 'paragraph' },
  ],
  portfolioHero: {
    displayName: { source: 'resume-name', text: '' },
    introduction: { source: 'resume-summary', text: 'INACTIVE_INTRO_OVERRIDE' },
    headline: { source: 'manual', text: customHeadline },
    photo: { source: 'url', url: selectedImage, driveCutout: { id: 'UNSELECTED_PHOTO_CUTOUT', version: '1' } },
    badges: { experience: { detail: 'EXPERIENCE_BADGE_DETAIL', privateValue: 'UNDECLARED_BADGE_VALUE' } },
  },
  portfolioContacts: { linkedin: { source: 'manual', text: 'https://www.linkedin.com/in/HIDDEN_CONTACT_VALUE/', hidden: true } },
  portfolioAbout: {
    subtitle: { source: 'manual', text: 'PORTFOLIO_ONLY_SUBTITLE' },
    cards: [{ title: { source: 'manual', text: 'HIDDEN_ABOUT_VALUE', hidden: true } }],
  },
  portfolioExperience: { fields: { role: { title: { source: 'manual', text: 'LEGACY_EXPERIENCE_OVERRIDE' } } } },
}
const pdfBytes = Buffer.concat([Buffer.from('%PDF-1.7\n%'), Buffer.from([0x80, 0xff]), Buffer.from('\n%%EOF')])

test.beforeEach(async ({ drive }) => {
  drive.seed('resume-portfolio-blank', { schema: 1, profile: publicOutputProfile })
})

function inspectWebsite(files, { pdf = false, hideExperience = false, hideName = false } = {}) {
  expect(Object.keys(files).sort()).toEqual([
    'index.html', 'portfolio.css', 'portfolio.js', ...(pdf ? ['resume.pdf'] : []),
  ])
  const html = strFromU8(files['index.html'])
  for (const bytes of Object.values(files)) {
    for (const value of inactiveValues) expect(Buffer.from(bytes).includes(value), value).toBe(false)
  }
  expect(html).toContain(hideName ? '<title>Portfolio</title>' : '<title>Fixture &lt;Portfolio&gt; &amp; Co</title>')
  if (hideName) expect(html).not.toContain('Portfolio&gt; &amp; Co')
  expect(html).toContain('href="./portfolio.css"')
  expect(html).toContain('src="./portfolio.js"')
  expect(html).not.toContain(customHeadline)
  expect(html).not.toContain('Preview only')
  expect(files['portfolio.css'].byteLength).toBeGreaterThan(0)
  expect(files['portfolio.js'].byteLength).toBeGreaterThan(0)

  const embedded = html.match(/<script id="portfolio-data" type="application\/json">([^<]*)<\/script>/)
  expect(embedded).not.toBeNull()
  const payload = JSON.parse(embedded[1])
  expect(Object.keys(payload).sort()).toEqual(pdf ? ['data', 'resumeLink'] : ['data'])
  expect(Object.keys(payload.data).sort()).toEqual([
    'about', 'approach', 'contact', 'experience', 'hero', 'name', 'projectBadgeDefault', 'projectsSection', 'skillsSection',
  ])
  expect(payload.data).toMatchObject({
    name: hideName ? '' : publicOutputProfile.name,
    hero: {
      introduction: storeInlineRun(linkedIntro, 7),
      headline: customHeadline,
      photoUrl: selectedImage,
      availability: '',
    },
    about: { subtitle: 'PORTFOLIO_ONLY_SUBTITLE', cards: [] },
    experience: hideExperience ? [] : [{
      id: 'role', title: 'Product Analyst', company: 'Fixture Works', location: '', dates: '',
      bullets: ['Improved onboarding.'],
    }],
  })
  expect(payload.data.contact).toEqual({ email: 'mailto:dana@example.test', linkedin: '' })
  if (hideExperience) {
    expect(html).not.toContain('Fixture Works')
    expect(html).not.toContain('Improved onboarding.')
    expect(payload.data.hero.badges).not.toHaveProperty('experience')
    expect(html).not.toContain('EXPERIENCE_BADGE_DETAIL')
  }
  expect(payload.data.projectsSection.projects.map(project => project.repoUrl)).toEqual([
    '', 'https://projects.example.test/accepted',
  ])
  if (pdf) {
    expect(payload.resumeLink).toEqual({ href: './resume.pdf', label: 'Download Resume PDF', download: true })
    expect(Buffer.from(files['resume.pdf'])).toEqual(pdfBytes)
  }
}

async function openPublisher(page) {
  await signIn(page, '/portfolio')
  await page.getByRole('button', { name: 'Publish Portfolio Website' }).click()
  return page.getByRole('dialog', { name: 'Publish Portfolio Website' })
}

test('Cloudflare manual publishing exports a static site ZIP with an optional PDF', async ({ page, context, drive }) => {
  const dialog = await openPublisher(page)
  await dialog.getByRole('combobox', { name: 'Destination' }).selectOption('cloudflare')
  await expect(dialog.getByRole('combobox', { name: 'Publish method' })).toHaveValue('manual')
  await dialog.getByRole('combobox', { name: 'Resume for visitors' }).selectOption('pdf')
  await dialog.getByLabel('Resume PDF', { exact: true }).setInputFiles({
    name: 'selected-fixture.pdf', mimeType: 'application/pdf', buffer: pdfBytes,
  })
  await dialog.getByRole('button', { name: 'Review website' }).click()
  await expect(dialog.getByRole('heading', { name: 'Review your website' })).toBeFocused({ timeout: 15_000 })
  await expect(dialog.getByRole('region', { name: 'Review your website' })
    .getByText('The downloadable resume may contain information that is hidden on your portfolio website.')).toBeVisible()
  await expect(dialog.getByText(/Resume download selected-fixture.pdf/)).toBeVisible()
  await expect(dialog.getByText(/Hidden on the website LinkedIn/)).toBeVisible()
  await expect(dialog.getByText('HIDDEN_CONTACT_VALUE', { exact: false })).toHaveCount(0)
  const download = page.waitForEvent('download')
  await dialog.getByRole('button', { name: /Download .*ZIP/ }).click()
  const file = await download
  const assets = unzipSync(await readFile(await file.path()))
  inspectWebsite(assets, { pdf: true })
  expect(drive.data('resume-portfolio-blank').profile.portfolioHero).toEqual(publicOutputProfile.portfolioHero)

  const visitor = await context.newPage()
  const types = { 'index.html': 'text/html', 'portfolio.css': 'text/css', 'portfolio.js': 'text/javascript', 'resume.pdf': 'application/pdf' }
  await visitor.route('**/generated/*', async route => {
    const name = new URL(route.request().url()).pathname.split('/').at(-1)
    await route.fulfill({ contentType: types[name], body: Buffer.from(assets[name]) })
  })
  await visitor.goto('/generated/index.html')
  await expect(visitor.getByRole('link', { name: 'Download Resume PDF' })).toHaveAttribute('href', './resume.pdf')
  await expect(visitor).toHaveTitle(publicOutputProfile.name)
  await expect(visitor.locator('#intro strong em u')).toHaveText(linkedIntro)
  await expect(visitor.locator('#intro').getByText(customHeadline, { exact: true })).toBeVisible()
  await expect(visitor.getByText('PORTFOLIO_ONLY_SUBTITLE', { exact: true })).toBeVisible()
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
    let publications = 0
    await page.route('**/api/' + provider + '/publish', route => {
      publications += 1
      return route.fulfill({ json: deployment })
    })
    if (!isGithub) {
      await signIn(page, '/portfolio')
      await page.locator('summary[data-portfolio-target="experience"]').click()
      await page.getByRole('combobox', { name: 'Experience visibility' }).selectOption('hidden')
      await page.getByRole('combobox', { name: 'Display name source' }).selectOption('hidden')
    }
    if (isGithub) await signIn(page, '/portfolio')
    await page.getByRole('button', { name: 'Publish Portfolio Website' }).click()
    const dialog = page.getByRole('dialog', { name: 'Publish Portfolio Website' })
    await dialog.getByRole('combobox', { name: 'Destination' }).selectOption(provider)
    await dialog.getByRole('textbox', { name: isGithub ? /Portfolio repository name/ : /Portfolio project name/ }).fill(siteName)
    if (isGithub) {
      await dialog.getByRole('combobox', { name: 'Resume for visitors' }).selectOption('pdf')
      await dialog.getByLabel('Resume PDF', { exact: true }).setInputFiles({
        name: 'selected-fixture.pdf', mimeType: 'application/pdf', buffer: pdfBytes,
      })
    }
    await dialog.getByRole('button', { name: 'Review website' }).click()
    await expect(dialog.getByRole('heading', { name: 'Review your website' })).toBeFocused({ timeout: 15_000 })
    if (!isGithub) {
      await expect(dialog.getByText(/Hidden on the website.*Experience/)).toBeVisible()
      await expect(dialog.getByText(/Resume download Not included/)).toBeVisible()
      await dialog.getByRole('button', { name: 'Cancel' }).click()
      expect(publications).toBe(0)
      await page.getByRole('button', { name: 'Publish Portfolio Website' }).click()
      await dialog.getByRole('button', { name: 'Review website' }).click()
    }
    const publishing = page.waitForRequest(request => request.url().endsWith('/api/' + provider + '/publish'))
    await dialog.getByRole('button', { name: 'Confirm publication' }).click()
    const { files, ...destination } = (await publishing).postDataJSON()
    expect(destination).toEqual(isGithub ? { repo: siteName } : { account, project: siteName })
    const decoded = Object.fromEntries(Object.entries(files).map(([name, data]) => [name, Buffer.from(data, 'base64')]))
    for (const [name, bytes] of Object.entries(decoded)) expect(files[name]).toBe(bytes.toString('base64'))
    inspectWebsite(decoded, { pdf: isGithub, hideExperience: !isGithub, hideName: !isGithub })
    await expect(dialog.getByRole('link', { name: /Open website/ })).toHaveAttribute('href', url, { timeout: 10_000 })
    if (!isGithub) {
      await dialog.getByRole('button', { name: 'Review website' }).click()
      await dialog.getByRole('button', { name: 'Confirm publication' }).click()
      await expect.poll(() => publications).toBe(2)
    }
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

test('publishing destinations and sessions are isolated across Google accounts even when disconnect fails', async ({ page }) => {
  const cfAccount = 'a'.repeat(32)
  const ownersSeen = { github: [], cloudflare: [] }
  await page.route('**/api/github/session', route => {
    ownersSeen.github.push(route.request().headers()['x-folio-owner'])
    return route.fulfill({ json: { enabled: true, installed: true, login: 'shared-gh' } })
  })
  await page.route('**/api/github/publish', route => route.fulfill({
    json: { repo: 'account-a-repo', sha: 'd'.repeat(40), repositoryUrl: 'https://github.com/shared-gh/account-a-repo' },
  }))
  await page.route('**/api/github/status?*', route => route.fulfill({ json: { state: 'live', url: 'https://shared-gh.github.io/account-a-repo/' } }))
  await page.route('**/api/cloudflare/session', route => {
    ownersSeen.cloudflare.push(route.request().headers()['x-folio-owner'])
    return route.fulfill({ json: { enabled: true, accounts: [{ id: cfAccount, name: 'CF Account' }] } })
  })
  await page.route('**/api/cloudflare/publish', route => route.fulfill({
    json: { account: cfAccount, project: 'account-a-cf', id: '12345678-1234-1234-1234-123456789abc', url: 'https://account-a-cf.pages.dev' },
  }))
  await page.route('**/api/cloudflare/status?*', route => route.fulfill({ json: { state: 'live', url: 'https://account-a-cf.pages.dev' } }))

  await signIn(page, '/portfolio')
  const dialog = page.getByRole('dialog', { name: 'Publish Portfolio Website' })
  await page.getByRole('button', { name: 'Publish Portfolio Website' }).click()
  await dialog.getByRole('combobox', { name: 'Destination' }).selectOption('github')
  await dialog.getByRole('textbox', { name: /Portfolio repository name/ }).fill('account-a-repo')
  await dialog.getByRole('button', { name: 'Review website' }).click()
  await dialog.getByRole('button', { name: 'Confirm publication' }).click()
  await expect(dialog.getByRole('link', { name: /Open website/ })).toBeVisible()

  await dialog.getByRole('combobox', { name: 'Destination' }).selectOption('cloudflare')
  await dialog.getByRole('textbox', { name: /Portfolio project name/ }).fill('account-a-cf')
  await dialog.getByRole('button', { name: 'Review website' }).click()
  await dialog.getByRole('button', { name: 'Confirm publication' }).click()
  await expect(dialog.getByRole('link', { name: /Open website/ })).toBeVisible()
  await dialog.getByRole('button', { name: 'Close' }).click()

  // Simulate failed/interrupted disconnect requests when Account A signs out.
  await page.route('**/api/github/disconnect', route => route.abort())
  await page.route('**/api/cloudflare/disconnect', route => route.abort())
  await page.getByRole('button', { name: 'Sign out' }).click()
  await expect(page.getByRole('button', { name: 'Continue with Google' })).toBeVisible()

  // Switch to Account B.
  await page.route('https://www.googleapis.com/drive/v3/about*', route => route.fulfill({
    json: { user: { permissionId: 'account-b', displayName: 'Account B' } },
  }))
  await page.getByRole('button', { name: 'Continue with Google' }).click()
  await expect(page.getByRole('button', { name: 'Publish Portfolio Website' })).toBeVisible()

  await page.getByRole('button', { name: 'Publish Portfolio Website' }).click()
  await dialog.getByRole('combobox', { name: 'Destination' }).selectOption('github')
  await expect(dialog.getByRole('textbox', { name: /Portfolio repository name/ })).toHaveValue('folio-portfolio')
  await dialog.getByRole('combobox', { name: 'Destination' }).selectOption('cloudflare')
  await expect(dialog.getByRole('textbox', { name: /Portfolio project name/ })).toHaveValue('folio-portfolio')
  expect(ownersSeen.github.at(-1)).toBe('account-b')
  expect(ownersSeen.cloudflare.at(-1)).toBe('account-b')
})

test('auth expiry while publication review dialog is open unmounts the dialog and clears publishing state', async ({ page }) => {
  await page.clock.install()
  await signIn(page, '/portfolio')
  await page.getByRole('button', { name: 'Publish Portfolio Website' }).click()
  const dialog = page.getByRole('dialog', { name: 'Publish Portfolio Website' })
  await dialog.getByRole('button', { name: 'Review website' }).click()
  await expect(dialog.getByRole('heading', { name: 'Review your website' })).toBeVisible({ timeout: 15_000 })

  await page.clock.fastForward(3_600_100)
  await expect(page.getByRole('alert')).toHaveText(/session expired/i)
  await expect(page.getByRole('heading', { name: 'Review your website' })).toHaveCount(0)
  await expect(page.getByRole('dialog', { name: 'Publish Portfolio Website' })).toHaveCount(0)
})
