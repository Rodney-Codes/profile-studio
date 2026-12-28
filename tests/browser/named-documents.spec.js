import { exampleProfile, expect, signIn, test } from './workspace.js'

test('named resumes open read-only from complete pages and preserve the current draft', async ({ page, drive }) => {
  const record = id => ({
    id, name: 'Shared name', version: '1', mimeType: 'application/json', parents: ['folder'],
    ownedByMe: true, trashed: false, appProperties: { kind: 'folio-document', documentId: `doc-${id}` },
  })
  let failure = true
  const requested = []
  drive.named((url, method) => {
    if (method !== 'GET') return
    if (url.pathname === '/drive/v3/files' && url.searchParams.get('fields')?.startsWith('nextPageToken')) {
      if (url.searchParams.get('q').includes("value='folder'")) return { body: { files: [{ id: 'folder', ownedByMe: true }] } }
      const cursor = url.searchParams.get('pageToken')
      requested.push(cursor)
      if (!cursor) return { body: { files: [], nextPageToken: 'second' } }
      return failure ? { status: 403, body: {} } : { body: { files: [record('one'), record('two')] } }
    }
    const id = url.pathname.split('/').at(-1)
    if (!['one', 'two'].includes(id)) return
    return { body: url.searchParams.has('fields') ? record(id) : {
      schema: 1, documentId: `doc-${id}`,
      resume: { templateId: id === 'one' ? 'blocks' : 'unavailable', appearanceId: 'classic',
        content: { ...exampleProfile, name: 'Read Only Fixture' } },
      portfolio: null,
    } }
  })
  await signIn(page)
  await page.getByRole('button', { name: 'Named resumes' }).click()
  const dialog = page.getByRole('dialog', { name: 'Named resumes' })
  await expect(dialog.getByRole('alert')).toContainText('403')
  await expect(dialog.getByText('No named resumes found.')).toHaveCount(0)
  failure = false
  await dialog.getByRole('button', { name: 'Refresh list' }).click()
  await expect(dialog.getByRole('button', { name: 'Shared name', exact: true })).toHaveCount(2)
  await dialog.getByRole('button', { name: 'Shared name', exact: true }).nth(1).click()
  await expect(dialog.getByRole('alert')).toContainText('unavailable template')
  await dialog.getByRole('button', { name: 'Shared name', exact: true }).first().click()
  const opened = page.getByRole('dialog', { name: 'Shared name' })
  await expect(opened.getByRole('region', { name: 'Resume preview' })).toContainText('Read Only Fixture')
  await expect(opened.getByRole('button', { name: 'Show portfolio' })).toHaveCount(0)
  await opened.getByRole('button', { name: 'Close' }).click()
  await expect(page.getByRole('heading', { name: 'Resume editor' })).toBeVisible()
  expect(requested).toEqual([null, 'second', null, 'second'])
  expect(drive.uploads).toEqual([])
})

test('existing browser sync pauses on permission denial and a lost upload response', async ({ page, drive }) => {
  drive.seed('resume-portfolio-blank', { schema: 1, profile: exampleProfile })
  await signIn(page)
  const name = page.getByRole('textbox', { name: 'Full name' })
  await expect(name).toHaveValue(exampleProfile.name)
  const sync = page.getByRole('button', { name: 'Sync now' })
  drive.failUpload(403)
  await name.fill('Locally retained fixture')
  await sync.click()
  await expect(page.getByText(/Sync paused.*403/)).toBeVisible()
  expect(drive.uploads.at(-1).expected).toBe('"1"')
  expect(drive.data('resume-portfolio-blank').profile.name).toBe(exampleProfile.name)
  drive.failUpload('lost')
  await sync.click()
  await expect(page.getByText(/Sync paused.*fetch/i)).toBeVisible()
  await expect(name).toHaveValue('Locally retained fixture')
  expect(drive.data('resume-portfolio-blank').profile.name).toBe(exampleProfile.name)
})

test('the legacy browser adapter cannot send an ETag that the media response did not expose', async ({ page, drive }) => {
  const seed = { schema: 1, profile: exampleProfile }
  drive.seed('resume-portfolio-blank', seed)
  drive.named((url, method) => method === 'GET' && url.pathname === '/drive/v3/files/resume-portfolio-blank'
    ? { body: seed } : undefined)
  drive.failUpload(403)
  await signIn(page)
  const name = page.getByRole('textbox', { name: 'Full name' })
  await expect(name).toHaveValue(exampleProfile.name)
  await name.fill('Missing validator fixture')
  await page.getByRole('button', { name: 'Sync now' }).click()
  await expect(page.getByText(/Sync paused.*403/)).toBeVisible()
  expect(drive.uploads.at(-1)).toEqual({ key: 'resume-portfolio-blank', expected: undefined })
  expect(drive.data('resume-portfolio-blank')).toEqual(seed)
})
