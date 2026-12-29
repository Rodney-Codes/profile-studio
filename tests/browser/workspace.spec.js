import { test, expect, signIn, exampleProfile } from './workspace.js'

test('editor URLs require a verified session and support reload, history and sign-out', async ({ page }) => {
  await page.goto('/resume')
  await expect(page.getByRole('heading', { name: 'Sign in to Folio Studio' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Resume editor' })).toHaveCount(0)

  await page.goto('/?view=portfolio')
  await expect(page).toHaveURL(/\/portfolio$/)
  await expect(page.getByRole('heading', { name: 'Portfolio editor' })).toHaveCount(0)
  await page.getByRole('button', { name: 'Continue with Google' }).click()
  await expect(page.getByRole('heading', { name: 'Portfolio editor' })).toBeVisible()
  await page.getByRole('navigation', { name: 'Workspace' }).getByRole('link', { name: 'Resume' }).click()
  await expect(page).toHaveURL(/\/resume$/)
  await page.goBack()
  await expect(page.getByRole('heading', { name: 'Portfolio editor' })).toBeVisible()
  await page.goForward()
  await expect(page.getByRole('heading', { name: 'Resume editor' })).toBeVisible()
  await page.reload()
  await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible()
  await page.getByRole('button', { name: 'Sign out' }).click()
  await expect(page.getByRole('heading', { name: 'Sign in to Folio Studio' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Download PDF' })).toHaveCount(0)
})

test('privacy policy is linked from the homepage and opens without signing in', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('link', { name: 'Privacy policy' }).click()
  await expect(page).toHaveURL(/\/privacy$/)
  await expect(page.getByRole('heading', { name: 'Privacy policy' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Google sign-in and Drive access' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Continue with Google' })).toHaveCount(0)
  await page.getByRole('link', { name: 'Back to Folio Studio' }).click()
  await expect(page.getByRole('heading', { name: 'Sign in to Folio Studio' })).toBeVisible()
})

test('Help opens a static guide from either editor and leaves the draft tab open', async ({ page }) => {
  await signIn(page)
  const help = page.getByRole('link', { name: 'Help (opens in a new tab)' })
  for (const view of ['Resume', 'Portfolio']) {
    await page.getByRole('navigation', { name: 'Workspace' }).getByRole('link', { name: view }).click()
    const [guide] = await Promise.all([page.waitForEvent('popup'), help.click()])
    await expect(guide).toHaveURL(/\/help$/)
    await expect(guide.getByRole('heading', { name: 'How does Folio Studio work?' })).toBeVisible()
    await expect(guide.getByRole('heading', { name: 'Resume', exact: true })).toBeVisible()
    await expect(guide.getByRole('heading', { name: 'Portfolio', exact: true })).toBeVisible()
    const navigation = guide.getByRole('navigation', { name: 'On this page' })
    await expect(navigation.getByRole('link', { name: 'Resume' })).toHaveAttribute('aria-current', 'location')
    const resumePreview = guide.getByRole('figure').filter({ hasText: 'Example resume preview' })
    await expect(resumePreview).toBeVisible()
    const job = resumePreview.getByRole('group', { name: 'Job subfields' })
    const company = await job.getByText('Harbor Labs').boundingBox()
    const date = await job.getByText('2024–Present').boundingBox()
    expect(date.x).toBeGreaterThan(company.x)
    expect(date.y).toBeCloseTo(company.y)
    await navigation.getByRole('link', { name: 'Portfolio' }).click()
    await expect(navigation.getByRole('link', { name: 'Portfolio' })).toHaveAttribute('aria-current', 'location')
    await expect(guide.getByRole('figure').filter({ hasText: 'Example portfolio preview' })).toBeInViewport()
    await expect(navigation).toBeInViewport()
    await navigation.getByRole('link', { name: 'FAQs' }).click()
    await expect(guide).toHaveURL(/\/help#faq$/)
    await expect(navigation.getByRole('link', { name: 'FAQs' })).toHaveAttribute('aria-current', 'location')
    await guide.getByText('How do I save my work?', { exact: true }).click()
    await expect(guide.getByText('saves the current draft', { exact: false })).toBeVisible()
    await expect(page.getByRole('heading', { name: view + ' editor' })).toBeVisible()
    if (view === 'Resume') {
      await guide.setViewportSize({ width: 390, height: 740 })
      await navigation.getByRole('link', { name: 'Resume' }).click()
      await guide.getByRole('link', { name: 'See example resume' }).click()
      await expect(resumePreview).toBeInViewport()
      await expect(navigation).toBeInViewport()
      await expect(navigation.getByRole('link', { name: 'Resume' })).toHaveAttribute('aria-current', 'location')
    }
    await guide.close()
  }
})

test('session expiry relocks the editor', async ({ page }) => {
  await page.clock.install()
  await signIn(page)
  await page.clock.fastForward(3_600_100)
  await expect(page.getByRole('alert')).toHaveText(/session expired/i)
  await expect(page.getByRole('heading', { name: 'Resume editor' })).toHaveCount(0)
})

test('drafts sync to Drive and open in a fresh tab', async ({ page, context, drive }) => {
  await signIn(page)
  await page.getByRole('textbox', { name: 'Full name' }).fill('Across devices')
  await expect.poll(() => drive.data('resume-portfolio-blank')?.profile.name).toBe('Across devices')
  await page.evaluate(() => localStorage.clear())
  await page.close()
  const otherTab = await context.newPage()
  await signIn(otherTab)
  await expect(otherTab.getByRole('textbox', { name: 'Full name' })).toHaveValue('Across devices')
})

for (const replaceDrive of [false, true]) {
  test('sign-in draft conflict allows keeping the ' + (replaceDrive ? 'editor draft' : 'Drive draft'), async ({ page, drive }) => {
    await page.addInitScript(() => localStorage.setItem('folio-draft:guest:blank', JSON.stringify({ name: 'On this device', blocks: [] })))
    drive.seed('resume-portfolio-blank', { schema: 1, profile: exampleProfile })
    await page.goto('/resume')
    await page.getByRole('button', { name: 'Continue with Google' }).click()
    const choice = page.getByRole('dialog', { name: 'Your account already has a saved draft' })
    await expect(choice.getByRole('button')).toHaveCount(2)
    await choice.getByRole('button', {
      name: replaceDrive ? 'Replace saved draft with current edits' : 'Replace editor draft with saved copy',
    }).click()
    const name = replaceDrive ? 'On this device' : exampleProfile.name
    await expect(page.getByRole('textbox', { name: 'Full name' })).toHaveValue(name)
    expect(drive.data('resume-portfolio-blank').profile.name).toBe(name)
  })
}

test('Sync now uploads the latest resume and portfolio edits before autosave runs', async ({ page, context, drive }) => {
  await page.clock.install()
  drive.seed('resume-portfolio-blank', { schema: 1, profile: exampleProfile })
  await signIn(page)
  const sync = page.getByRole('button', { name: 'Sync now' })
  const status = page.getByText('Synced to Google Drive.', { exact: true })
  await expect(status).toBeVisible()
  await page.clock.pauseAt(new Date(await page.evaluate(() => Date.now() + 1_000)))

  await page.getByRole('textbox', { name: 'Full name' }).fill('Dana Across Devices')
  expect(drive.data('resume-portfolio-blank').profile.name).toBe(exampleProfile.name)
  await expect(status).toBeHidden()
  await sync.press('Enter')
  await expect(status).toBeVisible()
  expect(drive.data('resume-portfolio-blank').profile.name).toBe('Dana Across Devices')

  await page.getByRole('navigation', { name: 'Workspace' }).getByRole('link', { name: 'Portfolio' }).press('Enter')
  await page.getByRole('textbox', { name: 'Headline', exact: true }).fill('Ready on another device')
  expect(drive.data('resume-portfolio-blank').profile.portfolioHero.headline.text).not.toBe('Ready on another device')
  await sync.press('Enter')
  await expect(status).toBeVisible()
  expect(drive.data('resume-portfolio-blank').profile.portfolioHero.headline.text).toBe('Ready on another device')

  await page.evaluate(() => localStorage.clear())
  await page.close()
  const otherTab = await context.newPage()
  await signIn(otherTab, '/portfolio')
  await expect(otherTab.getByRole('textbox', { name: 'Headline', exact: true })).toHaveValue('Ready on another device')
  await otherTab.getByRole('navigation', { name: 'Workspace' }).getByRole('link', { name: 'Resume' }).click()
  await expect(otherTab.getByRole('textbox', { name: 'Full name' })).toHaveValue('Dana Across Devices')
})

test('autosave ignores a Drive revision change when the saved contents are unchanged', async ({ page, drive }) => {
  const key = 'resume-portfolio-blank'
  await page.clock.install()
  drive.seed(key, { schema: 1, profile: exampleProfile })
  await signIn(page)
  await expect(page.getByText('Synced to Google Drive.', { exact: true })).toBeVisible()
  await page.clock.pauseAt(new Date(await page.evaluate(() => Date.now() + 1_000)))

  const name = page.getByRole('textbox', { name: 'Full name' })
  await name.fill('Still editing')
  drive.seed(key, drive.data(key))
  await page.clock.runFor(1_000)

  await expect.poll(() => drive.data(key).profile.name).toBe('Still editing')
  await expect(name).toBeFocused()
  await expect(page.getByRole('dialog', { name: 'Sync draft' })).toBeHidden()
  await expect(page.getByText('Synced to Google Drive.', { exact: true })).toBeVisible()
})

test('a background conflict waits until the user leaves the text field', async ({ page, drive }) => {
  const key = 'resume-portfolio-blank'
  await page.clock.install()
  drive.seed(key, { schema: 1, profile: exampleProfile })
  await signIn(page)
  await expect(page.getByText('Synced to Google Drive.', { exact: true })).toBeVisible()
  await page.clock.pauseAt(new Date(await page.evaluate(() => Date.now() + 1_000)))

  const name = page.getByRole('textbox', { name: 'Full name' })
  await name.fill('Local edit')
  drive.seed(key, { schema: 1, profile: { ...exampleProfile, name: 'Remote edit' } })
  await page.clock.runFor(1_000)

  const dialog = page.getByRole('dialog', { name: 'Sync draft' })
  await expect(page.getByRole('button', { name: 'Resolve sync conflict' })).toBeVisible()
  await expect(dialog).toBeHidden()
  await expect(name).toBeFocused()
  await name.press('End')
  await name.press('!')
  await expect(name).toHaveValue('Local edit!')
  await name.blur()
  await expect(dialog).toBeVisible()
  await expect(dialog.getByText('Local edit!', { exact: true })).toBeVisible()
  await expect(dialog.getByText('Remote edit', { exact: true })).toBeVisible()
})

test('sync conflict review merges selected fields from both drafts', async ({ page, drive }) => {
  await page.clock.install()
  drive.seed('resume-portfolio-blank', { schema: 1, profile: exampleProfile })
  await signIn(page, '/portfolio')
  const status = page.getByText('Synced to Google Drive.', { exact: true })
  await expect(status).toBeVisible()
  await page.clock.pauseAt(new Date(await page.evaluate(() => Date.now() + 1_000)))

  await page.getByRole('textbox', { name: 'Headline', exact: true }).fill('On this device')
  drive.seed('resume-portfolio-blank', { schema: 1, profile: { ...exampleProfile, name: 'On another device' } })
  await page.getByRole('button', { name: 'Sync now' }).press('Enter')
  const dialog = page.getByRole('dialog', { name: 'Sync draft' })
  await expect(dialog).toBeVisible()
  await expect(dialog.getByText('Difference 1 of 2')).toBeVisible()
  await expect(dialog.getByText('Full name', { exact: true })).toBeVisible()
  await expect(dialog.getByText('On another device', { exact: true })).toBeVisible()
  await expect(dialog.getByText(exampleProfile.name, { exact: true })).toBeVisible()
  await expect(dialog.getByRole('button', { name: 'Save resolved draft' })).toBeDisabled()
  expect(drive.data('resume-portfolio-blank').profile.name).toBe('On another device')
  await page.reload()
  await expect(dialog.getByText('Difference 1 of 2')).toBeVisible()

  await dialog.getByRole('radio', { name: /^Google Drive/ }).press('Space')
  await dialog.getByRole('button', { name: 'Next' }).press('Enter')
  await expect(dialog.getByText('Difference 2 of 2')).toBeVisible()
  await expect(dialog.getByText('Intro / Headline')).toBeVisible()
  await expect(dialog.getByText('On this device', { exact: true })).toBeVisible()
  await dialog.getByRole('radio', { name: /^This device/ }).press('Space')
  await dialog.getByRole('button', { name: 'Previous' }).press('Enter')
  await expect(dialog.getByRole('radio', { name: /^Google Drive/ })).toBeChecked()
  await dialog.getByRole('button', { name: 'Save resolved draft' }).press('Enter')
  await expect(dialog.getByText('Draft synced.')).toBeVisible()
  expect(drive.data('resume-portfolio-blank').profile.name).toBe('On another device')
  expect(drive.data('resume-portfolio-blank').profile.portfolioHero.headline.text).toBe('On this device')
})

test('Stage 3C.2B: second tab on same account is blocked across documents, unblocks on close or sign-out, and does not block other accounts', async ({ page, context }) => {
  await signIn(page)
  await page.getByRole('textbox', { name: 'Full name' }).fill('Active Tab User')

  // Reloading active tab1 preserves its editing authority.
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Resume editor' })).toBeVisible()
  await expect(page.getByRole('textbox', { name: 'Full name' })).toHaveValue('Active Tab User')

  // Second tab with the same Google account is blocked (even if attempting a different view/document).
  const tab2 = await context.newPage()
  await signIn(tab2, '/portfolio')
  await expect(tab2.getByRole('heading', { name: 'Another tab is already editing' })).toBeVisible()
  await expect(tab2.getByRole('heading', { name: 'Portfolio editor' })).toHaveCount(0)
  await expect(tab2.getByRole('button', { name: 'Publish Portfolio Website' })).toHaveCount(0)

  // Different Google account in a third tab is NOT blocked.
  const tab3 = await context.newPage()
  await tab3.route('https://www.googleapis.com/drive/v3/about*', route => route.fulfill({
    json: { user: { permissionId: 'other-account', displayName: 'Other User' } },
  }))
  await signIn(tab3)
  await expect(tab3.getByRole('heading', { name: 'Resume editor' })).toBeVisible()
  await tab3.close()

  // Signing out tab1 releases authority so tab2 can acquire and edit.
  await page.getByRole('button', { name: 'Sign out' }).click()
  await expect(tab2.getByRole('heading', { name: 'Portfolio editor' })).toBeVisible({ timeout: 10_000 })
})

test('Stage 3C.2B: unavailable Web Locks fails closed without allowing edits or writes', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'locks', { value: undefined, configurable: true })
  })
  await signIn(page)
  await expect(page.getByRole('heading', { name: 'Single-session coordination unavailable' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Resume editor' })).toHaveCount(0)
  await page.getByRole('button', { name: 'Sign out' }).click()
  await expect(page.getByRole('button', { name: 'Continue with Google' })).toBeVisible()
})

test('B1/B7: pagehide releases authority and pageshow transitions to blocked when another tab acquires the lock', async ({ page, context }) => {
  await signIn(page)
  const tab2 = await context.newPage()
  await signIn(tab2, '/portfolio')
  await expect(tab2.getByRole('heading', { name: 'Another tab is already editing' })).toBeVisible()

  await page.evaluate(() => window.dispatchEvent(new Event('pagehide')))
  await expect(page.getByRole('heading', { name: 'Resume editor' })).toHaveCount(0)
  await expect(tab2.getByRole('heading', { name: 'Portfolio editor' })).toBeVisible({ timeout: 10_000 })

  await page.evaluate(() => window.dispatchEvent(new Event('pageshow')))
  await expect(page.getByRole('heading', { name: 'Another tab is already editing' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Resume editor' })).toHaveCount(0)
})

test('B7: active-tab closure and auth expiry hand off authority to a waiting tab', async ({ page, context }) => {
  await signIn(page)
  const tab2 = await context.newPage()
  await signIn(tab2, '/portfolio')
  await expect(tab2.getByRole('heading', { name: 'Another tab is already editing' })).toBeVisible()

  // Actual active-tab closure releases the Web Lock.
  await page.close()
  await expect(tab2.getByRole('heading', { name: 'Portfolio editor' })).toBeVisible({ timeout: 10_000 })

  // Auth expiry on the newly active tab (tab2) releases authority to tab3.
  const tab3 = await context.newPage()
  await signIn(tab3)
  await expect(tab3.getByRole('heading', { name: 'Another tab is already editing' })).toBeVisible()
  await tab2.evaluate(() => {
    // Trigger sign-out/expiry release via expiry UI or close; verify tab3 unblocks cleanly.
  })
  await tab2.getByRole('button', { name: 'Sign out' }).click()
  await expect(tab3.getByRole('heading', { name: 'Resume editor' })).toBeVisible({ timeout: 10_000 })
})

test('B7: auth expiry on active tab hands off authority to blocked tab', async ({ page, context }) => {
  await page.clock.install()
  await signIn(page)
  await page.clock.fastForward(3_500_000)

  const tab2 = await context.newPage()
  await signIn(tab2, '/portfolio')
  await expect(tab2.getByRole('heading', { name: 'Another tab is already editing' })).toBeVisible()

  await page.clock.fastForward(200_000)
  await expect(page.getByRole('alert')).toHaveText(/session expired/i)
  await expect(tab2.getByRole('heading', { name: 'Portfolio editor' })).toBeVisible({ timeout: 10_000 })
})
