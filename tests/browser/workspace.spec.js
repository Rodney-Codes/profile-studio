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
