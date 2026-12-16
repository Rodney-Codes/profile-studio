import { jsPDF } from 'jspdf'
import { expect, samplePhoto, signIn, test } from './workspace.js'

function resumePdf() {
  const pdf = new jsPDF()
  pdf.setFontSize(21)
  pdf.text('Avery Taylor', 20, 20)
  pdf.setFontSize(10)
  pdf.text('avery@example.test | +1 (415) 555-0142 |', 20, 28)
  pdf.textWithLink('LinkedIn', 89, 28, { url: 'https://www.linkedin.com/in/avery-taylor/' })
  pdf.setFontSize(14)
  pdf.text('Work History', 20, 44)
  pdf.setFontSize(11)
  pdf.text('Product Analyst | Acme | Remote | 2021 - 2024', 20, 52)
  pdf.text('- Improved reporting.', 24, 60)
  pdf.setFontSize(14)
  pdf.text('Selected Projects', 20, 74)
  pdf.setFontSize(11)
  pdf.textWithLink('Open Research', 20, 82, { url: 'https://example.com/research' })
  pdf.text('- Built a public data catalog.', 24, 90)
  return Buffer.from(pdf.output('arraybuffer'))
}

test('PDF import fills contact details and resume sections after review', async ({ page, drive }) => {
  await signIn(page)
  await page.getByRole('textbox', { name: 'Full name' }).fill('Existing draft name')
  await page.getByRole('textbox', { name: 'Phone' }).fill('555 0101')
  await page.getByRole('button', { name: 'Sync now' }).click()
  await expect(page.getByText('Synced to Google Drive.', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Import PDF' }).click()
  const dialog = page.getByRole('dialog', { name: 'Import a resume' })
  const writes = []
  const trackWrites = request => { if (!['GET', 'OPTIONS'].includes(request.method())) writes.push(request.url()) }
  page.on('request', trackWrites)
  await dialog.getByLabel('Resume PDF').setInputFiles({
    name: 'resume.pdf', mimeType: 'application/pdf', buffer: resumePdf(),
  })

  await expect(dialog.getByRole('heading', { name: 'Review extracted details' })).toBeVisible()
  await expect(dialog.getByLabel('Resume PDF')).toHaveValue('')
  page.off('request', trackWrites)
  expect(writes).toEqual([])
  expect(drive.data('resume-portfolio-blank').profile.name).toBe('Existing draft name')
  const counter = dialog.getByRole('status')
  await expect(counter).toContainText('0 of 14 accepted')
  await expect(dialog.getByRole('button', { name: 'Apply import' })).toBeDisabled()
  await expect(dialog.getByRole('group', { name: 'Email', exact: true })).toContainText('avery@example.test')
  const phone = dialog.getByRole('group', { name: 'Phone', exact: true })
  await expect(phone).toContainText('+1 (415) 555-0142')
  await expect(dialog.getByRole('group', { name: 'LinkedIn profile' })).toContainText('https://www.linkedin.com/in/avery-taylor/')

  await dialog.getByRole('button', { name: 'Reject all' }).click()
  await expect(counter).toContainText('14 rejected')
  const name = dialog.getByRole('group', { name: 'Full name', exact: true })
  await name.getByRole('button', { name: 'Modify' }).click()
  await expect(name.getByRole('textbox')).toHaveValue('Avery Taylor')
  await name.getByRole('textbox').fill('Avery J. Taylor')
  await name.getByRole('button', { name: 'Done' }).click()
  await name.getByRole('checkbox', { name: 'Select Full name' }).check()
  await expect(counter).toContainText('1 selected')
  await dialog.getByRole('button', { name: 'Accept selected' }).click()
  await expect(counter).toContainText('1 of 14 accepted')
  await dialog.getByRole('button', { name: 'Accept all' }).click()
  await expect(counter).toContainText('14 of 14 accepted')
  await phone.getByRole('button', { name: 'Reject', exact: true }).click()

  await dialog.locator('summary').filter({ hasText: 'Product Analyst' }).click()
  await expect(dialog.getByRole('group', { name: 'Heading 2.1' })).toContainText('Acme')
  const location = dialog.getByRole('group', { name: 'Heading 2.2' })
  await expect(location).toContainText('Remote')
  await location.getByRole('button', { name: 'Delete' }).click()
  await expect(location).toHaveCount(0)
  await expect(dialog.getByRole('group', { name: 'Heading 2.3' })).toContainText('2021 - 2024')
  await dialog.locator('summary').filter({ hasText: 'Open Research' }).click()
  await expect(dialog.getByRole('group', { name: 'Project link' })).toContainText('https://example.com/research')
  await expect(counter).toContainText('12 of 13 accepted')
  await dialog.evaluate(element => { element.scrollTop = element.scrollHeight })
  const toolbarBox = await dialog.locator('.resume-import-toolbar').boundingBox()
  const dialogBox = await dialog.boundingBox()
  expect(toolbarBox.y - dialogBox.y).toBeGreaterThanOrEqual(0)
  expect(toolbarBox.y - dialogBox.y).toBeLessThan(48)
  await expect(dialog.getByRole('button', { name: 'Apply import' })).toBeDisabled()
  await dialog.getByRole('checkbox', { name: /Apply accepted changes/ }).check()
  await dialog.getByRole('button', { name: 'Apply import' }).click()
  await expect(dialog).toBeHidden()
  await expect(page.getByRole('textbox', { name: 'Full name' })).toHaveValue('Avery J. Taylor')
  await page.getByRole('button', { name: 'Sync now' }).click()
  await expect(page.getByText('Synced to Google Drive.', { exact: true })).toBeVisible()
  const { profile } = drive.data('resume-portfolio-blank')
  expect(profile.blocks.map(({ level, heading, body }) => [level, heading, body])).toEqual([
    [1, 'Work History', ''],
    [2, 'Product Analyst', 'Improved reporting.'],
    [1, 'Selected Projects', ''],
    [2, 'Open Research', 'Built a public data catalog.'],
  ])
  expect(profile.phone).toBe('555 0101')
  expect(profile.blocks[1].fields.map(field => field.value)).toEqual(['Acme', '2021 - 2024'])
  expect(profile.resumeCompilation.experience).toEqual([profile.blocks[0].id])
  expect(profile.resumeCompilation.projects).toEqual([profile.blocks[2].id])
  expect(Object.keys(drive.data('resume-portfolio-blank'))).toEqual(['schema', 'profile'])
})

test('dense experience entries keep wrapped achievements and aligned dates together', async ({ page, drive }) => {
  await signIn(page)
  const pdf = new jsPDF()
  pdf.setFontSize(20)
  pdf.text('Avery Taylor', 20, 18)
  pdf.setFontSize(11)
  pdf.setFont('helvetica', 'bold')
  pdf.text('Professional Experience', 20, 29)
  pdf.setFontSize(10)
  pdf.text('Product Analyst', 20, 35)
  pdf.setFont('helvetica', 'normal')
  pdf.text('Acme | Remote', 20, 39)
  pdf.text('Jul 2022 -- Present', 175, 39, { align: 'right' })
  pdf.text('• Automated project updates and published weekly', 24, 43)
  pdf.setFont('helvetica', 'bold')
  pdf.text('digests for product stakeholders', 29, 47)
  pdf.setFont('helvetica', 'normal')
  pdf.text('• Built a reporting tool for executives', 24, 51)
  pdf.setFont('helvetica', 'bold')
  pdf.text('with monthly trend comparisons', 29, 55)
  pdf.text('Business Analyst', 20, 61)
  pdf.setFont('helvetica', 'normal')
  pdf.text('Example Co | Pune, India', 20, 65)
  pdf.text('Jan 2020 -- Jun 2022', 175, 65, { align: 'right' })
  pdf.text('• Led interviews across three teams.', 24, 69)

  await page.getByRole('button', { name: 'Import PDF' }).click()
  const dialog = page.getByRole('dialog', { name: 'Import a resume' })
  await dialog.getByLabel('Resume PDF').setInputFiles({
    name: 'experience.pdf', mimeType: 'application/pdf', buffer: Buffer.from(pdf.output('arraybuffer')),
  })
  await expect(dialog.getByRole('heading', { name: 'Review extracted details' })).toBeVisible()
  await expect(dialog.locator('summary')).toHaveCount(3)
  await dialog.getByRole('button', { name: 'Accept all' }).click()
  await dialog.getByRole('button', { name: 'Apply import' }).click()
  await page.getByRole('button', { name: 'Sync now' }).click()
  await expect(page.getByText('Synced to Google Drive.', { exact: true })).toBeVisible()
  const { profile } = drive.data('resume-portfolio-blank')
  expect(profile.blocks.slice(1).map(({ heading, fields, body, format }) => ({
    heading, fields: fields.map(field => field.value), body, format,
  }))).toEqual([
    {
      heading: 'Product Analyst', fields: ['Acme', 'Remote', 'Jul 2022 -- Present'], format: 'round',
      body: 'Automated project updates and published weekly digests for product stakeholders\nBuilt a reporting tool for executives with monthly trend comparisons',
    },
    {
      heading: 'Business Analyst', fields: ['Example Co', 'Pune, India', 'Jan 2020 -- Jun 2022'], format: 'round',
      body: 'Led interviews across three teams.',
    },
  ])
})

test('two-column resumes keep work and skills in their own sections', async ({ page, drive }) => {
  await signIn(page)
  const pdf = new jsPDF()
  pdf.setFontSize(22)
  pdf.text('Avery Taylor', 20, 20)
  pdf.setFontSize(14)
  pdf.text('Work Experience', 20, 42)
  pdf.text('Technical Skills', 125, 42)
  pdf.setFontSize(11)
  pdf.text('Research Assistant', 20, 50)
  pdf.text('Technical writing', 125, 50)
  pdf.text('- Ran a research project.', 20, 58)
  pdf.text('Data visualization', 125, 58)

  await page.getByRole('button', { name: 'Import PDF' }).click()
  const dialog = page.getByRole('dialog', { name: 'Import a resume' })
  await dialog.getByLabel('Resume PDF').setInputFiles({
    name: 'two-columns.pdf', mimeType: 'application/pdf', buffer: Buffer.from(pdf.output('arraybuffer')),
  })
  await expect(dialog.getByText(/appears to use columns/)).toBeVisible()
  await dialog.getByRole('button', { name: 'Accept all' }).click()
  await dialog.getByRole('button', { name: 'Apply import' }).click()
  await page.getByRole('button', { name: 'Sync now' }).click()
  await expect(page.getByText('Synced to Google Drive.', { exact: true })).toBeVisible()
  const { profile } = drive.data('resume-portfolio-blank')
  expect(profile.blocks.map(({ level, heading, body }) => [level, heading, body])).toEqual([
    [1, 'Work Experience', ''],
    [2, 'Research Assistant', 'Ran a research project.'],
    [1, 'Technical Skills', 'Technical writing\nData visualization'],
  ])
  expect(profile.resumeCompilation.projects).toEqual([])
})

test('image-only PDFs leave the current draft intact', async ({ page }) => {
  await signIn(page)
  const pdf = new jsPDF()
  pdf.addImage(samplePhoto, 'PNG', 20, 20, 150, 180)
  await page.getByRole('button', { name: 'Import PDF' }).click()
  const dialog = page.getByRole('dialog', { name: 'Import a resume' })
  await dialog.getByLabel('Resume PDF').setInputFiles({
    name: 'scan.pdf', mimeType: 'application/pdf', buffer: Buffer.from(pdf.output('arraybuffer')),
  })
  await expect(dialog.getByRole('alert')).toContainText('no selectable text')
  await expect(dialog.getByRole('button', { name: 'Apply import' })).toHaveCount(0)
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await expect(page.getByRole('textbox', { name: 'Full name' })).toHaveValue('')
})
