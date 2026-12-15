import { test, expect, signIn, exampleProfile } from './workspace.js'

test('resume blocks support formatting, subheadings, order, and live preview', async ({ page }) => {
  await signIn(page)
  const preview = page.frameLocator('iframe[title="Resume preview"]')
  await page.getByRole('textbox', { name: 'Full name' }).fill('Dana Test')
  await page.getByRole('textbox', { name: 'Email', exact: true }).fill(exampleProfile.email)
  await page.getByRole('textbox', { name: /LinkedIn profile/ }).fill(exampleProfile.linkedin)
  await page.getByRole('button', { name: 'Add details' }).click()
  await page.getByRole('textbox', { name: 'Display text' }).fill('My website')
  await page.getByRole('textbox', { name: 'Link (optional)' }).fill('https://example.test/')

  await page.getByRole('button', { name: 'Add heading block' }).click()
  const first = page.getByRole('region', { name: 'Resume content' }).locator('.resume-block').first()
  await first.getByRole('textbox', { name: 'Heading 1 value' }).fill('Work')
  await first.getByRole('combobox', { name: 'Heading level' }).selectOption('2')
  await first.getByRole('button', { name: 'Add heading 2.1' }).click()
  await first.getByRole('textbox', { name: 'Heading 2.1', exact: true }).fill('2024-2025')
  await first.getByRole('combobox', { name: 'Body format' }).selectOption('numbered')
  await first.getByRole('textbox', { name: /^Body text/ }).fill('**Designed** a *workflow*\nUsed a literal \\*')
  await page.getByRole('button', { name: 'Add heading block' }).click()
  const second = page.getByRole('region', { name: 'Resume content' }).locator('.resume-block').last()
  await second.getByRole('textbox', { name: 'Heading 1 value' }).fill('Education')
  await second.getByRole('button', { name: 'Move up' }).click()

  await expect(preview.locator('.heading-block > :is(h1, h2)')).toHaveText(['Education', 'Work'])
  await expect(preview.getByText('2024-2025')).toBeVisible()
  await expect(preview.locator('li strong')).toHaveText('Designed')
  await expect(preview.locator('li em')).toHaveText('workflow')
  await expect(preview.locator('ol li').last()).toHaveText('Used a literal *')
  await expect(preview.getByRole('link', { name: 'My website' })).toHaveAttribute('href', 'https://example.test/')
  await expect(preview.getByRole('link', { name: 'LinkedIn' })).toHaveAttribute('href', exampleProfile.linkedin)
  await page.locator('summary').filter({ hasText: /^Resume templates/ }).click()
  const templates = page.getByRole('group', { name: 'Resume templates' })
  await expect(templates.getByRole('radio', { name: /Template 1/ })).toBeChecked()
  await expect(templates.getByRole('radio', { name: /Template 3/ })).toBeVisible()
  await templates.getByText('Template 2', { exact: true }).click()
  await expect(preview.locator('header h1')).toHaveCSS('text-align', 'left')
  await page.getByText('Resume formatting', { exact: true }).click()
  await page.getByText('Name formatting', { exact: true }).click()
  const fontSize = page.getByRole('group', { name: 'Name formatting' }).getByRole('spinbutton', { name: /Font size/ })
  await fontSize.fill('18')
  await page.getByRole('group', { name: 'Name formatting' }).getByLabel('Font color').fill('#005533')
  await expect(preview.locator('header h1')).toHaveCSS('color', 'rgb(0, 85, 51)')
  await page.getByRole('checkbox', { name: 'Use universal formatting' }).check()
  await expect(fontSize).toBeDisabled()
  await page.getByRole('checkbox', { name: 'Use universal formatting' }).uncheck()
  await expect(fontSize).toHaveValue('18')
})

test('resume export opens the current document in a new tab', async ({ page, context, drive }) => {
  drive.seed('resume-portfolio-blank', { schema: 1, profile: exampleProfile })
  await signIn(page)
  const opened = context.waitForEvent('page')
  await page.getByRole('link', { name: 'Export Resume' }).click()
  const exportTab = await opened
  await expect(exportTab.getByRole('heading', { name: exampleProfile.name })).toBeVisible()
  await expect(exportTab.getByRole('button', { name: 'Print / Save as PDF' })).toBeEnabled()
  await page.getByRole('button', { name: 'Sign out' }).click()
  await expect(exportTab.getByRole('button', { name: 'Print / Save as PDF' })).toBeDisabled()
})

test('Drive version history generates a PDF, keeps five versions, and restores an editable copy', async ({ page, drive }) => {
  const previous = Array.from({ length: 5 }, (_, index) => ({
    id: 'old-' + index,
    savedAt: new Date(Date.UTC(2024, 0, 5 - index)).toISOString(),
    pdf: 'data:application/pdf;base64,JVBERi0xLjc=',
    snapshot: { ...exampleProfile, name: 'Earlier copy ' + (index + 1) },
  }))
  drive.seed('resume-portfolio-blank', { schema: 1, profile: exampleProfile })
  drive.seed('resume-history-blank', { schema: 1, versions: previous })
  await signIn(page)
  await page.getByRole('button', { name: 'Resume versions' }).click()
  const dialog = page.getByRole('dialog', { name: 'Resume versions' })
  await expect(dialog.getByRole('link', { name: 'Download PDF' })).toHaveCount(5)
  await dialog.getByRole('button', { name: 'Save Version' }).click()
  await expect(dialog.getByText('Resume version saved.')).toBeVisible({ timeout: 20_000 })
  const { versions } = drive.data('resume-history-blank')
  expect(versions.map(version => version.snapshot.name)).toEqual([
    exampleProfile.name, 'Earlier copy 1', 'Earlier copy 2', 'Earlier copy 3', 'Earlier copy 4',
  ])
  expect(Buffer.from(versions[0].pdf.split(',')[1], 'base64').subarray(0, 5).toString()).toBe('%PDF-')
  await dialog.getByRole('button', { name: 'Save Version' }).click()
  await expect(dialog.getByText('This version is already saved.')).toBeVisible({ timeout: 20_000 })
  await dialog.getByRole('button', { name: 'Restore' }).nth(1).click()
  await dialog.getByRole('button', { name: 'Close' }).click()
  await expect(page.getByRole('textbox', { name: 'Full name' })).toHaveValue('Earlier copy 1')
})

test('editing a long resume preserves the scroll position in the preview', async ({ page, drive }) => {
  const profile = {
    ...exampleProfile,
    blocks: exampleProfile.blocks.map((block, index) => index === 0
      ? { ...block, body: Array.from({ length: 90 }, (_, line) => 'Resume paragraph ' + line).join('\n\n') }
      : block),
  }
  drive.seed('resume-portfolio-blank', { schema: 1, profile })
  await signIn(page)
  const root = page.frameLocator('iframe[title="Resume preview"]').locator('html')
  await expect(root.getByText('Resume paragraph 89')).toBeAttached()
  const scrollTop = await root.evaluate(element => {
    element.scrollTop = 300
    return element.scrollTop
  })
  expect(scrollTop).toBeGreaterThan(0)
  await page.getByRole('textbox', { name: 'Full name' }).fill('Updated resume name')
  await expect(root.getByRole('heading', { name: 'Updated resume name' })).toBeVisible()
  await expect.poll(() => root.evaluate(element => element.scrollTop)).toBe(scrollTop)
})
