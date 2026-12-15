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
  await expect(page.getByRole('link', { name: 'Export Resume' })).toHaveCount(0)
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
