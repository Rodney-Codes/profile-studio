import { readFile } from 'node:fs/promises'
import { test, expect, signIn, exampleProfile } from './workspace.js'

async function downloadPdf(page) {
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Download PDF' }).click(),
  ])
  const bytes = await readFile(await download.path())
  expect(bytes.subarray(0, 5).toString()).toBe('%PDF-')
  return { bytes, filename: download.suggestedFilename() }
}

async function readPdf(bytes, inspectPage) {
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs')
  const task = getDocument({ data: new Uint8Array(bytes), verbosity: 0, useSystemFonts: false, fontExtraProperties: Boolean(inspectPage) })
  try {
    const pdf = await task.promise
    const pages = []
    for (let number = 1; number <= pdf.numPages; number += 1) {
      const page = await pdf.getPage(number)
      const { items } = await page.getTextContent()
      pages.push({ items, view: page.view, annotations: await page.getAnnotations(), ...await inspectPage?.(page, items) })
    }
    return pages
  } finally {
    await task.destroy()
  }
}

test('resume blocks support formatting, subheadings, order, and live preview', async ({ page }) => {
  await signIn(page)
  const preview = page.getByRole('region', { name: 'Resume preview', exact: true })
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
  const body = first.getByRole('textbox', { name: /^Body text/ })
  const controls = first.getByRole('group', { name: /Inline formatting for Body text/ })
  await body.fill('Designed a workflow')
  await body.evaluate(element => {
    const text = element.querySelector('p').firstChild
    getSelection().setBaseAndExtent(text, 0, text, 'Designed'.length)
  })
  await controls.getByRole('button', { name: 'Bold', exact: true }).click()
  await body.evaluate(element => {
    const text = element.querySelector('p').lastChild
    getSelection().setBaseAndExtent(text, text.length - 'workflow'.length, text, text.length)
  })
  await controls.getByRole('button', { name: 'Italic', exact: true }).click()
  await body.press('Control+End')
  await body.press('Enter')
  await body.pressSequentially('Used a literal *')
  await page.getByRole('button', { name: 'Add heading block' }).click()
  const second = page.getByRole('region', { name: 'Resume content' }).locator('.resume-block').last()
  await second.getByRole('textbox', { name: 'Heading 1 value' }).fill('Education')
  await second.getByRole('button', { name: 'Move up' }).click()

  await expect(preview).toContainText(/Education.*Work.*2024-2025.*Designed.*workflow.*Used a literal \*/is)
  await expect(preview.getByRole('link', { name: 'My website', exact: true })).toHaveAttribute('href', 'https://example.test/')
  await expect(preview.getByRole('link', { name: 'LinkedIn', exact: true })).toHaveAttribute('href', exampleProfile.linkedin)
  await page.locator('summary').filter({ hasText: /^Resume templates/ }).click()
  const templates = page.getByRole('group', { name: 'Resume templates' })
  await expect(templates.getByRole('radio', { name: /Template 1/ })).toBeChecked()
  await expect(templates.getByRole('radio', { name: /Template 3/ })).toBeVisible()
  await templates.getByText('Template 2', { exact: true }).click()
  await expect(templates.getByRole('radio', { name: /Template 2/ })).toBeChecked()
  await page.getByText('Resume formatting', { exact: true }).click()
  await page.getByText('Name formatting', { exact: true }).click()
  const fontSize = page.getByRole('group', { name: 'Name formatting' }).getByRole('spinbutton', { name: /Font size/ })
  await fontSize.fill('18')
  await page.getByRole('group', { name: 'Name formatting' }).getByLabel('Font color').fill('#005533')
  const { bytes } = await downloadPdf(page)
  const { OPS } = await import('pdfjs-dist/legacy/build/pdf.mjs')
  const [firstPage] = await readPdf(bytes, async (pdfPage, items) => {
    const operators = await pdfPage.getOperatorList()
    const colors = operators.argsArray.filter((_, index) => operators.fnArray[index] === OPS.setFillRGBColor).flat()
    const name = items.find(item => item.str.includes('Dana'))
    return { colors, name }
  })
  expect(firstPage.name.transform[4]).toBeLessThan(60)
  expect(firstPage.name.height).toBeCloseTo(18)
  expect(firstPage.colors).toContain('#005533')
  await page.getByRole('checkbox', { name: 'Use universal formatting' }).check()
  await expect(fontSize).toBeDisabled()
  await page.getByRole('checkbox', { name: 'Use universal formatting' }).uncheck()
  await expect(fontSize).toHaveValue('18')
})

test('inline emphasis is visible while editing and survives undo, sync and export', async ({ page, drive }) => {
  const profile = {
    ...exampleProfile,
    blocks: exampleProfile.blocks.map(block => block.id === 'summary'
      ? { ...block, body: '**Existing bold** and *existing italic*.\nShared emphasis' }
      : block),
  }
  drive.seed('resume-portfolio-blank', { schema: 1, profile })
  await signIn(page)
  const summary = page.getByRole('region', { name: 'Resume content' }).locator('.resume-block').first()
  await summary.locator(':scope > details > summary').click()
  const body = summary.getByRole('textbox', { name: 'Body text', exact: true })
  await expect(body.locator('strong')).toHaveText('Existing bold')
  await expect(body.locator('em')).toHaveText('existing italic')
  const toolbar = summary.getByRole('group', { name: 'Inline formatting for Body text' })
  const controls = ['Increase font size', 'Decrease font size', 'Bold', 'Italic', 'Underline', 'Strikethrough']
  for (const name of controls) {
    const control = toolbar.getByRole('button', { name, exact: true })
    await expect(control).toBeDisabled()
    await expect(control.locator('..')).toHaveAttribute('title', name)
  }
  expect((await toolbar.boundingBox()).y).toBeGreaterThan((await body.boundingBox()).y)
  await body.press('Control+End')
  await body.press('Shift+Home')
  for (const key of ['b', 'i', 'u']) await body.press('Control+' + key)
  await expect(body.locator('strong')).toHaveText('Existing bold')
  await expect(body.locator('em')).toHaveText('existing italic')
  await expect(body.locator('u')).toHaveCount(0)
  for (const name of controls.slice(2)) {
    await toolbar.getByRole('button', { name, exact: true }).click()
  }
  await toolbar.getByRole('button', { name: 'Decrease font size' }).click()
  await expect(body.locator('[data-folio-size="90"]')).toHaveText('Shared emphasis')
  await toolbar.getByRole('button', { name: 'Increase font size' }).click()
  await expect(body.locator('[data-folio-size]')).toHaveCount(0)
  await toolbar.getByRole('button', { name: 'Increase font size' }).click()
  await expect(body.locator('[data-folio-size="110"]')).toHaveText('Shared emphasis')
  const styledText = body.locator('strong em u s')
  await expect(styledText).toHaveText('Shared emphasis')
  await expect(styledText).toHaveCSS('font-style', 'italic')
  await expect(styledText).toHaveCSS('font-synthesis-style', 'auto')
  await body.press('Control+z')
  await expect(body.locator('[data-folio-size]')).toHaveCount(0)
  await body.press('Control+Shift+z')
  await expect(body.locator('[data-folio-size="110"]')).toHaveText('Shared emphasis')
  const resume = page.getByRole('region', { name: 'Resume preview', exact: true })
  await expect(resume).toContainText('Shared emphasis')
  await page.getByRole('button', { name: 'Sync now' }).click()
  await expect(page.getByText('Synced to Google Drive.', { exact: true })).toBeVisible()
  await page.reload()
  await summary.locator(':scope > details > summary').click()
  await expect(body.locator('strong em u')).toHaveText('Shared emphasis')

  const { bytes } = await downloadPdf(page)
  expect((await readPdf(bytes)).flatMap(page => page.items).map(item => item.str).join(' ')).toContain('Shared emphasis')
  await page.getByRole('navigation', { name: 'Workspace' }).getByRole('link', { name: 'Portfolio' }).click()
  const portfolio = page.frameLocator('iframe[title="Portfolio preview"]')
  await expect(portfolio.locator('#intro [data-folio-size="110"] strong em u s')).toHaveText('Shared emphasis')
  await page.getByRole('combobox', { name: 'Introduction source' }).selectOption('manual')
  const introduction = page.getByRole('textbox', { name: 'Introduction', exact: true })
  await introduction.fill('Portfolio emphasis')
  await introduction.press('Control+a')
  await page.getByRole('group', { name: 'Inline formatting for Introduction' }).getByRole('button', { name: 'Underline' }).click()
  await expect(introduction.locator('u')).toHaveText('Portfolio emphasis')
  await expect(portfolio.locator('#intro u')).toHaveText('Portfolio emphasis')
})

test('resume downloads the previewed A4 PDF with selectable text and links in the correct positions', async ({ page, drive }) => {
  await page.addInitScript(() => {
    const arrayBuffer = Blob.prototype.arrayBuffer
    Blob.prototype.arrayBuffer = async function () {
      const buffer = await arrayBuffer.call(this)
      if (this.type === 'application/pdf') window.previewPdfBlob = this
      return buffer
    }
  })
  const projectUrl = 'https://example.test/report'
  const profile = {
    ...exampleProfile,
    blocks: exampleProfile.blocks.map((block, index) => {
      if (index === 0) {
        const paragraphs = Array.from({ length: 90 }, (_, line) => 'Resume paragraph ' + line)
        return { ...block, body: [block.body, ...paragraphs].join('\n\n') }
      }
      return block.id === 'project-a' ? { ...block, url: projectUrl } : block
    }),
  }
  drive.seed('resume-portfolio-blank', { schema: 1, profile })
  await signIn(page)
  const name = page.getByRole('textbox', { name: 'Full name' })
  await expect(page.getByRole('button', { name: 'Download PDF' })).toBeEnabled()
  await name.fill('Temporary name')
  await expect(page.getByRole('button', { name: 'Download PDF' })).toBeDisabled()
  await name.fill('Dana Updated')
  const { bytes, filename } = await downloadPdf(page)
  expect(filename).toMatch(/^DU_.*\.pdf$/)
  expect(page.context().pages()).toEqual([page])
  const preview = page.getByRole('region', { name: 'Resume preview', exact: true })
  await expect(preview).toContainText(/Dana\s*Updated/i)
  const previewBytes = await page.evaluate(async () => Array.from(new Uint8Array(await window.previewPdfBlob.arrayBuffer())))
  expect(bytes.equals(Buffer.from(previewBytes))).toBe(true)

  const pdf = await readPdf(bytes)
  expect(pdf.length).toBeGreaterThan(1)
  await expect(preview.getByRole('group', { name: /^Page \d+$/ })).toHaveCount(pdf.length)
  for (const { view: [left, bottom, right, top] } of pdf) {
    expect((right - left) * 25.4 / 72).toBeCloseTo(210, 2)
    expect((top - bottom) * 25.4 / 72).toBeCloseTo(297, 2)
  }
  const text = pdf.flatMap(page => page.items).map(item => item.str + (item.hasEOL ? '\n' : '')).join('')
  expect(text.replace(/\s+/g, '').toLowerCase()).toContain('danaupdated')
  expect(text.indexOf(exampleProfile.email)).toBeGreaterThanOrEqual(0)
  expect(text.indexOf(exampleProfile.email)).toBeLessThan(text.indexOf(exampleProfile.blocks[0].body))
  expect(text.replace(/\s+/g, '')).toContain('Resumeparagraph89')
  expect(pdf.slice(1).some(sheet => sheet.items.map(item => item.str).join('').includes('Resume paragraph 89'))).toBe(true)
  expect(pdf[0].items.some(item => item.str === 'Reporting dashboard')).toBe(false)
  expect(text.replace(/\s+/g, '')).toContain(exampleProfile.blocks[0].body.replace(/\s+/g, ''))

  for (const [label, url] of [['LinkedIn', exampleProfile.linkedin], [exampleProfile.email, 'mailto:' + exampleProfile.email],
    ['Reporting dashboard', projectUrl]]) {
    const matchesUrl = link => link.url === url || link.unsafeUrl === url
    const pdfPage = pdf.find(page => page.annotations.some(matchesUrl))
    const annotation = pdfPage?.annotations.find(matchesUrl)
    expect(annotation, label).toBeDefined()
    const [x1, y1, x2, y2] = annotation.rect
    const textAtLink = pdfPage.items.filter(item => {
      const [, , , , x, y] = item.transform
      const middle = y + item.height / 4
      return x < x2 && x + item.width > x1 && middle > y1 && middle < y2
    }).map(item => item.str).join('')
    expect(textAtLink, label).toContain(label)
  }
  await page.getByRole('button', { name: 'Sign out' }).click()
  await expect(page.getByRole('button', { name: 'Download PDF' })).toHaveCount(0)
})

test('resume PDF embeds the preview font and paints nested underlines and strikethroughs', async ({ page, drive }) => {
  const phrase = 'DECORATED'
  const profile = {
    ...exampleProfile,
    blocks: exampleProfile.blocks.map((block, index) => index === 0
      ? { ...block, body: '<span data-folio-emphasis="15">' + phrase + '</span>', bodyStyle: { font: 'georgia' } }
      : block),
  }
  drive.seed('resume-portfolio-blank', { schema: 1, profile })
  await signIn(page)
  const preview = page.getByRole('region', { name: 'Resume preview', exact: true })
  await expect(preview).toContainText(phrase)
  const { bytes } = await downloadPdf(page)
  const pdf = await readPdf(bytes, async (pdfPage, items) => {
    const text = items.find(item => item.str === phrase)
    if (!text) return { text: items.map(item => item.str).join('|') }
    const { createCanvas } = await import('@napi-rs/canvas')
    const viewport = pdfPage.getViewport({ scale: 3 })
    const canvas = createCanvas(viewport.width, viewport.height)
    const canvasContext = canvas.getContext('2d')
    await pdfPage.render({ canvas, canvasContext, viewport, background: '#fff' }).promise
    const { name: font, data: embeddedFont } = pdfPage.commonObjs.get(text.fontName)
    const [left, baseline] = viewport.convertToViewportPoint(...text.transform.slice(4))
    const width = Math.floor(text.width * viewport.scale)
    const height = Math.ceil(text.height * viewport.scale)
    const pixels = canvasContext.getImageData(Math.round(left + width * 0.15), Math.floor(baseline) - height,
      Math.floor(width * 0.7), height + 6)
    const darkRows = Array.from({ length: pixels.height }, (_, row) => {
      const start = row * pixels.width * 4
      let dark = 0
      for (let offset = start; offset < start + pixels.width * 4; offset += 4) {
        if (pixels.data[offset] < 90) dark += 1
      }
      return dark / pixels.width > 0.9 ? row : -1
    }).filter(row => row !== -1)
    return { font, fontBytes: embeddedFont?.length, darkRows }
  })
  expect(pdf[0].font, pdf[0].text).toBe('Gelasio-BoldItalic')
  expect(pdf[0].fontBytes).toBeGreaterThan(0)
  expect(Math.max(...pdf[0].darkRows) - Math.min(...pdf[0].darkRows)).toBeGreaterThan(5)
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
  const summary = page.getByRole('region', { name: 'Resume content' }).locator('.resume-block').first()
  await summary.locator(':scope > details > summary').click()
  const body = summary.getByRole('textbox', { name: 'Body text', exact: true })
  const toolbar = summary.getByRole('group', { name: 'Inline formatting for Body text' })
  const before = await toolbar.boundingBox()
  const editorScroll = await body.evaluate(element => {
    element.scrollTop = 120
    return element.scrollTop
  })
  expect(editorScroll).toBeGreaterThan(0)
  expect((await toolbar.boundingBox()).y).toBe(before.y)
  const root = page.getByRole('region', { name: 'Resume preview', exact: true })
  await expect(root).toContainText('Resume paragraph 89')
  const scrollTop = await root.evaluate(element => {
    element.scrollTop = 300
    return element.scrollTop
  })
  expect(scrollTop).toBeGreaterThan(0)
  await page.getByRole('textbox', { name: 'Full name' }).fill('Updated resume name')
  await expect(root).toContainText(/Updated\s*resume\s*name/i)
  await expect.poll(() => root.evaluate(element => element.scrollTop)).toBe(scrollTop)
})
