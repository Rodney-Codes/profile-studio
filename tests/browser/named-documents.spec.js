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

test('Stage 3C.2C: opens a schema 2 named document, preserves local autosave, manually syncs immutable revisions, and blocks stale sync', async ({ page, context }) => {
  const { buildRevisionAppProperties, createRevisionEnvelope } = await import('../../src/revisionGraph.js')
  const docId = '11111111-1111-4111-8111-111111111111'
  const rev1 = await createRevisionEnvelope({
    documentId: docId,
    revisionId: '22222222-2222-4222-8222-222222222222',
    parentRevisionIds: [],
    op: 'save',
    name: 'Principal Resume',
    resume: {
      templateId: 'blocks',
      appearanceId: 'modern',
      content: {
        name: 'Dana Named',
        blocks: [{ id: 'summary', level: 1, heading: 'Summary', body: 'Initial named body.', fields: [], format: 'paragraph' }],
      },
    },
    portfolio: null,
  })

  const revFiles = new Map([
    ['file-rev-1', {
      id: 'file-rev-1', name: rev1.name, mimeType: 'application/json', parents: ['folder'],
      ownedByMe: true, trashed: false, appProperties: buildRevisionAppProperties(rev1), payload: JSON.stringify(rev1),
    }],
  ])
  let seq = 1
  const createdUploads = []
  let simulateRemoteFork = false

  await context.route('https://www.googleapis.com/**', async route => {
    const request = route.request()
    const url = new URL(request.url())
    const q = url.searchParams.get('q') ?? ''
    if (url.pathname === '/drive/v3/files' && request.method() === 'GET' && q.includes("value='folder'")) {
      return route.fulfill({ json: { files: [{ id: 'folder', ownedByMe: true }] } })
    }
    if (url.pathname === '/drive/v3/files' && request.method() === 'GET' && q.includes('folio-document')) {
      const list = [...revFiles.values()]
      if (simulateRemoteFork) {
        const forkRev = await createRevisionEnvelope({
          documentId: docId,
          revisionId: '99999999-9999-4999-8999-999999999999',
          parentRevisionIds: [rev1.revisionId],
          op: 'save',
          name: rev1.name,
          resume: rev1.resume,
          portfolio: null,
        })
        list.push({
          id: 'file-rev-fork', name: forkRev.name, mimeType: 'application/json', parents: ['folder'],
          ownedByMe: true, trashed: false, appProperties: buildRevisionAppProperties(forkRev), payload: JSON.stringify(forkRev),
        })
      }
      return route.fulfill({ json: { incompleteSearch: false, files: list } })
    }
    if (url.pathname === '/drive/v3/files/generateIds') {
      return route.fulfill({ json: { ids: [`reserved-rev-${++seq}`] } })
    }
    if (url.pathname.startsWith('/upload/drive/v3/files') && request.method() === 'POST') {
      const bodyText = request.postDataBuffer().toString('utf8')
      const parts = bodyText.split(/--folio-[^\r\n]+/)
      const meta = JSON.parse(parts[1].slice(parts[1].indexOf('\r\n\r\n') + 4).trim())
      const payload = parts[2].slice(parts[2].indexOf('\r\n\r\n') + 4).trim()
      if (meta.appProperties?.kind === 'folio-document-revision') {
        const rec = { id: meta.id, name: meta.name, mimeType: 'application/json', parents: meta.parents, ownedByMe: true, trashed: false, appProperties: meta.appProperties, payload }
        revFiles.set(meta.id, rec)
        createdUploads.push(JSON.parse(payload))
        return route.fulfill({ json: rec })
      }
    }
    if (url.pathname.startsWith('/drive/v3/files/') && request.method() === 'GET') {
      const id = url.pathname.split('/').at(-1)
      const rec = revFiles.get(id)
      if (rec) {
        if (url.searchParams.get('alt') === 'media') {
          return route.fulfill({ contentType: 'application/json', body: rec.payload })
        }
        return route.fulfill({ json: rec })
      }
    }
    return route.fallback()
  })

  await signIn(page)
  await page.getByRole('button', { name: 'Named resumes' }).click()
  const dialog = page.getByRole('dialog', { name: 'Named resumes' })
  await dialog.getByRole('button', { name: 'Principal Resume' }).click()

  await expect(page.getByRole('heading', { name: 'Resume editor — Principal Resume' })).toBeVisible()
  await expect(page.getByRole('textbox', { name: 'Full name' })).toHaveValue('Dana Named')
  await expect(page.getByText('Synced to Google Drive.')).toBeVisible()

  // Edit locally: autosaves locally without creating a Drive revision yet.
  await page.getByRole('textbox', { name: 'Full name' }).fill('Dana Local Edit')
  await expect(page.getByText('Saved on this device.')).toBeVisible()
  expect(createdUploads).toHaveLength(0)

  // Reload and reopen: local unsynced edit is preserved!
  await page.reload()
  await page.getByRole('button', { name: 'Named resumes' }).click()
  await dialog.getByRole('button', { name: 'Principal Resume' }).click()
  await expect(page.getByRole('textbox', { name: 'Full name' })).toHaveValue('Dana Local Edit')
  await expect(page.getByText('Saved on this device.')).toBeVisible()

  // Manual Sync now writes an immutable schema 2 revision (and preserves portfolio: null when unedited).
  await page.getByRole('button', { name: 'Sync now' }).click()
  await expect(page.getByText('Synced to Google Drive.')).toBeVisible()
  expect(createdUploads).toHaveLength(1)
  expect(createdUploads[0].parentRevisionIds).toEqual([rev1.revisionId])
  expect(createdUploads[0].resume.content.name).toBe('Dana Local Edit')
  expect(createdUploads[0].portfolio).toBeNull()

  // Named document uses its own document-scoped Drive photo storage (not fixed-slot).
  await page.getByRole('navigation', { name: 'Workspace' }).getByRole('link', { name: 'Portfolio' }).click()
  await page.locator('summary', { hasText: 'Profile photo' }).click()
  await page.getByRole('combobox', { name: 'Photo source' }).selectOption('drive')
  await expect(page.getByText('This draft has no saved photo. You can upload one above.')).toBeVisible()
  await page.getByRole('navigation', { name: 'Workspace' }).getByRole('link', { name: 'Resume' }).click()

  // C1: Missing/corrupted sync anchor preserves unsynced local draft and blocks Sync now.
  await page.getByRole('textbox', { name: 'Full name' }).fill('Dana Preserved Unsynced')
  await page.evaluate(id => localStorage.removeItem(`folio-sync:test-account:doc:${id}`), docId)
  await page.reload()
  await page.getByRole('button', { name: 'Named resumes' }).click()
  await dialog.getByRole('button', { name: 'Principal Resume' }).click()
  await expect(page.getByRole('textbox', { name: 'Full name' })).toHaveValue('Dana Preserved Unsynced')
  await expect(page.getByText(/Sync paused\. Local sync state could not be verified/)).toBeVisible()
  await expect(page.getByRole('button', { name: 'Sync now' })).toBeDisabled()

  // Remote conflict prevents unsafe write when reopened cleanly.
  await page.evaluate(id => {
    localStorage.removeItem(`folio-draft:google:test-account:doc:${id}`)
    localStorage.removeItem(`folio-sync:test-account:doc:${id}`)
  }, docId)
  await page.reload()
  await page.getByRole('button', { name: 'Named resumes' }).click()
  await dialog.getByRole('button', { name: 'Principal Resume' }).click()
  await expect(dialog).toBeHidden()
  simulateRemoteFork = true
  await page.getByRole('textbox', { name: 'Full name' }).fill('Dana Blocked Edit')
  await page.getByRole('button', { name: 'Sync now' }).click()
  await expect(page.getByText(/Sync paused\./)).toBeVisible()
  expect(createdUploads).toHaveLength(1)
})

test('named-document management: create, import fixed-slot, rename, duplicate, delete and restore', async ({ page, context, drive }) => {
  const fixedProfile = { ...exampleProfile, name: 'Fixed Slot Original' }
  drive.seed('resume-portfolio-existing', { schema: 1, profile: fixedProfile })

  const revFiles = new Map()
  let seq = 1
  await context.route('https://www.googleapis.com/**', async route => {
    const request = route.request()
    const url = new URL(request.url())
    const q = url.searchParams.get('q') ?? ''
    if (url.pathname === '/drive/v3/files' && request.method() === 'GET' && q.includes("value='folder'")) {
      return route.fulfill({ json: { files: [{ id: 'folder', ownedByMe: true }] } })
    }
    if (url.pathname === '/drive/v3/files' && request.method() === 'GET' && q.includes('folio-document')) {
      const docMatch = /key='documentId' and value='([^']+)'/.exec(q)
      const files = [...revFiles.values()].filter(f => !docMatch || f.appProperties?.documentId === docMatch[1])
      return route.fulfill({ json: { incompleteSearch: false, files } })
    }
    if (url.pathname === '/drive/v3/files/generateIds') {
      return route.fulfill({ json: { ids: [`mgmt-rev-${++seq}`] } })
    }
    if (url.pathname.startsWith('/upload/drive/v3/files') && request.method() === 'POST') {
      const bodyText = request.postDataBuffer().toString('utf8')
      const parts = bodyText.split(/--folio-[^\r\n]+/)
      const meta = JSON.parse(parts[1].slice(parts[1].indexOf('\r\n\r\n') + 4).trim())
      const payload = parts[2].slice(parts[2].indexOf('\r\n\r\n') + 4).trim()
      if (meta.appProperties?.kind === 'folio-document-revision') {
        const rec = { id: meta.id, name: meta.name, mimeType: 'application/json', parents: meta.parents, ownedByMe: true, trashed: false, appProperties: meta.appProperties, payload }
        revFiles.set(meta.id, rec)
        return route.fulfill({ json: rec })
      }
    }
    if (url.pathname.startsWith('/drive/v3/files/') && request.method() === 'GET') {
      const id = url.pathname.split('/').at(-1)
      const rec = revFiles.get(id)
      if (rec) {
        if (url.searchParams.get('alt') === 'media') {
          return route.fulfill({ contentType: 'application/json', body: rec.payload })
        }
        return route.fulfill({ json: rec })
      }
    }
    return route.fallback()
  })

  await signIn(page)
  const dialog = page.getByRole('dialog', { name: 'Named resumes' })

  // 1. Create new named resume.
  await page.getByRole('button', { name: 'Named resumes' }).click()
  await dialog.getByLabel('New named resume').fill('Created Resume')
  await dialog.getByRole('button', { name: 'Create' }).click()
  await expect(dialog).toBeHidden()
  await expect(page.getByRole('heading', { name: 'Resume editor — Created Resume' })).toBeVisible()

  // 2. Import fixed-slot existing draft without modifying original.
  await page.getByRole('button', { name: 'Named resumes' }).click()
  await dialog.getByLabel('Import source draft').selectOption('existing')
  await dialog.getByLabel('Imported resume name').fill('Imported Existing')
  await dialog.getByRole('button', { name: 'Import' }).click()
  await expect(dialog).toBeHidden()
  await expect(page.getByRole('heading', { name: 'Resume editor — Imported Existing' })).toBeVisible()
  await expect(page.getByRole('textbox', { name: 'Full name' })).toHaveValue('Fixed Slot Original')
  expect(drive.data('resume-portfolio-existing').profile.name).toBe('Fixed Slot Original')

  // 3. Rename, Duplicate, Delete (tombstone), and Restore.
  await page.getByRole('button', { name: 'Named resumes' }).click()
  const createdItem = dialog.locator('li', { hasText: 'Created Resume' })
  await createdItem.getByRole('button', { name: 'Rename' }).click()
  await dialog.getByLabel('Rename resume').fill('Renamed Resume')
  await dialog.getByRole('button', { name: 'Save name' }).click()
  await expect(dialog.getByRole('button', { name: 'Renamed Resume' })).toBeVisible()

  const renamedItem = page.locator('li').filter({ has: page.getByRole('button', { name: 'Renamed Resume', exact: true }) })
  await renamedItem.getByRole('button', { name: 'Duplicate' }).click()
  await expect(dialog.getByRole('button', { name: 'Renamed Resume (Copy)' })).toBeVisible()

  await renamedItem.getByRole('button', { name: 'Delete' }).click()
  await dialog.getByRole('button', { name: 'Confirm delete' }).click()
  await expect(dialog.getByRole('button', { name: 'Renamed Resume', exact: true })).toHaveCount(0)

  await dialog.locator('summary', { hasText: 'Deleted resumes (1)' }).click()
  await dialog.getByRole('button', { name: 'Restore' }).click()
  await expect(dialog.getByRole('button', { name: 'Renamed Resume', exact: true })).toBeVisible()

  // M1: Background document with unsynced local edits blocks rename and delete while another document is open.
  await page.evaluate(() => {
    for (const k of Object.keys(localStorage)) {
      if (k.startsWith('folio-draft:google:test-account:doc:')) {
        localStorage.setItem(k, JSON.stringify({ name: 'Unsynced Background Edit', blocks: [] }))
      }
    }
  })
  const bgItem = page.locator('li').filter({ has: page.getByRole('button', { name: 'Renamed Resume', exact: true }) })
  await bgItem.getByRole('button', { name: 'Rename', exact: true }).click()
  await dialog.getByLabel('Rename resume').fill('Should Not Rename')
  await dialog.getByRole('button', { name: 'Save name' }).click()
  await expect(dialog.getByRole('alert')).toContainText(/unsynced local edits/i)
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await bgItem.getByRole('button', { name: 'Delete' }).click()
  await dialog.getByRole('button', { name: 'Confirm delete' }).click()
  await expect(dialog.getByRole('alert')).toContainText(/unsynced local edits/i)
  await dialog.getByRole('button', { name: 'Cancel' }).click()

  // M1: Active sync-blocked document blocks rename and delete.
  await page.evaluate(() => {
    for (const k of Object.keys(localStorage)) {
      if (k.startsWith('folio-sync:test-account:doc:')) localStorage.removeItem(k)
    }
  })
  await dialog.getByRole('button', { name: 'Renamed Resume', exact: true }).click()
  await expect(dialog).toBeHidden()
  await expect(page.getByText(/Sync paused\./)).toBeVisible()
  await page.getByRole('button', { name: 'Named resumes' }).click()
  await bgItem.getByRole('button', { name: 'Rename', exact: true }).click()
  await dialog.getByLabel('Rename resume').fill('Blocked Rename')
  await dialog.getByRole('button', { name: 'Save name' }).click()
  await expect(dialog.getByRole('alert')).toContainText(/Syncing is paused|unsynced/i)
})

test('named-document version history: save, duplicate check, restore confirmation, rename/delete retention, and duplicate/import isolation', async ({ page, drive }) => {
  const { buildRevisionAppProperties, createRevisionEnvelope } = await import('../../src/revisionGraph.js')
  const fixedProfile = { ...exampleProfile, name: 'Fixed Slot Name' }
  drive.seed('resume-portfolio-existing', { schema: 1, profile: fixedProfile })

  const docId = 'aaaa1111-1111-4111-8111-111111111111'
  const rev1 = await createRevisionEnvelope({
    documentId: docId,
    revisionId: 'bbbb2222-2222-4222-8222-222222222222',
    parentRevisionIds: [],
    op: 'save',
    name: 'Versioned Resume',
    resume: {
      templateId: 'blocks',
      appearanceId: 'modern',
      content: {
        name: 'V1 Name',
        blocks: fixedProfile.blocks,
      },
    },
    portfolio: null,
  })

  const driveFiles = new Map([
    ['rev-1', {
      id: 'rev-1',
      name: rev1.name,
      mimeType: 'application/json',
      parents: ['folder'],
      ownedByMe: true,
      trashed: false,
      appProperties: buildRevisionAppProperties(rev1),
      payload: JSON.stringify(rev1),
    }],
  ])
  let nextId = 1

  await page.route('https://www.googleapis.com/**', async route => {
    const req = route.request()
    const url = new URL(req.url())
    const q = url.searchParams.get('q') || ''
    if (url.pathname === '/drive/v3/files' && q.includes("value='folder'")) {
      return route.fulfill({ json: { incompleteSearch: false, files: [{ id: 'folder', ownedByMe: true }] } })
    }
    if (url.pathname === '/drive/v3/files' && q.includes('folio-resume-version')) {
      const docMatch = q.match(/key='documentId' and value='([^']+)'/)
      const files = [...driveFiles.values()].filter(f => f.appProperties?.kind === 'folio-resume-version'
        && (!docMatch || f.appProperties?.documentId === docMatch[1]))
      return route.fulfill({ json: { incompleteSearch: false, files } })
    }
    if (url.pathname === '/drive/v3/files' && q.includes('folio-document-revision')) {
      const docMatch = q.match(/key='documentId' and value='([^']+)'/)
      const files = [...driveFiles.values()].filter(f => f.appProperties?.kind === 'folio-document-revision'
        && (!docMatch || f.appProperties?.documentId === docMatch[1]))
      return route.fulfill({ json: { incompleteSearch: false, files } })
    }
    if (url.pathname === '/drive/v3/files/generateIds') {
      return route.fulfill({ json: { ids: [`gen-file-${nextId++}`] } })
    }
    if (url.pathname === '/upload/drive/v3/files' && req.method() === 'POST') {
      const text = req.postDataBuffer().toString('utf8')
      const parts = text.split(/--folio-[^\r\n]+/)
      const meta = JSON.parse(parts[1].split('\r\n\r\n')[1].trim())
      const payload = parts[2].split('\r\n\r\n')[1].trim()
      if (meta.appProperties?.kind === 'folio-document-revision' || meta.appProperties?.kind === 'folio-resume-version') {
        const rec = {
          id: meta.id,
          name: meta.name,
          mimeType: 'application/json',
          parents: meta.parents,
          ownedByMe: true,
          trashed: false,
          appProperties: meta.appProperties,
          payload,
        }
        driveFiles.set(rec.id, rec)
        return route.fulfill({ json: rec })
      }
    }
    if (url.pathname.startsWith('/drive/v3/files/') && req.method() === 'GET') {
      const rec = driveFiles.get(decodeURIComponent(url.pathname.split('/').at(-1)))
      if (rec) {
        if (url.searchParams.get('alt') === 'media') return route.fulfill({ body: rec.payload, contentType: 'application/json' })
        return route.fulfill({ json: rec })
      }
    }
    return route.fallback()
  })

  await signIn(page)
  await page.getByRole('button', { name: 'Named resumes' }).click()
  const docsDialog = page.getByRole('dialog', { name: 'Named resumes' })
  await docsDialog.getByRole('button', { name: 'Versioned Resume' }).click()
  await expect(docsDialog).toBeHidden()
  await expect(page.getByRole('textbox', { name: 'Full name' })).toHaveValue('V1 Name')

  // Save V1 version and verify duplicate detection.
  await page.getByRole('button', { name: 'Resume versions' }).click()
  const verDialog = page.getByRole('dialog', { name: 'Resume versions' })
  await verDialog.getByRole('button', { name: 'Save Version' }).click()
  await expect(verDialog.getByText('Resume version saved.')).toBeVisible({ timeout: 20_000 })
  await expect(verDialog.getByRole('link', { name: 'Download PDF' })).toHaveCount(1)
  await verDialog.getByRole('button', { name: 'Save Version' }).click()
  await expect(verDialog.getByText('This version is already saved.')).toBeVisible({ timeout: 20_000 })
  await verDialog.getByRole('button', { name: 'Close' }).click()

  // Edit locally without syncing, then attempt Restore -> requires confirmation; Cancel preserves unsynced edit.
  await page.getByRole('textbox', { name: 'Full name' }).fill('Unsynced Edit')
  await expect(page.getByText('Saved on this device.')).toBeVisible()
  await page.getByRole('button', { name: 'Resume versions' }).click()
  await verDialog.getByRole('button', { name: 'Restore' }).click()
  await expect(verDialog.getByText('Unsynced local changes will be replaced.')).toBeVisible()
  await verDialog.getByRole('button', { name: 'Cancel' }).click()
  await verDialog.getByRole('button', { name: 'Close' }).click()
  await expect(page.getByRole('textbox', { name: 'Full name' })).toHaveValue('Unsynced Edit')

  // Confirm restore applies V1 Name, preserves unsynced/local autosave state, and enables Sync now.
  await page.getByRole('button', { name: 'Resume versions' }).click()
  await verDialog.getByRole('button', { name: 'Restore' }).click()
  await verDialog.getByRole('button', { name: 'Confirm restore' }).click()
  await expect(verDialog.getByText(/Resume restored in the editor\./)).toBeVisible()
  await verDialog.getByRole('button', { name: 'Close' }).click()
  await expect(page.getByRole('textbox', { name: 'Full name' })).toHaveValue('V1 Name')

  // Rename, tombstone delete, and restore document -> version history is preserved.
  await page.getByRole('button', { name: 'Named resumes' }).click()
  const row = docsDialog.locator('li').filter({ hasText: 'Versioned Resume' })
  await row.getByRole('button', { name: 'Rename', exact: true }).click()
  await docsDialog.getByLabel('Rename resume').fill('Renamed Versioned Resume')
  await docsDialog.getByRole('button', { name: 'Save name' }).click()
  const renamedRow = docsDialog.locator('li').filter({ hasText: 'Renamed Versioned Resume' })
  await expect(renamedRow).toBeVisible()
  await renamedRow.getByRole('button', { name: 'Delete' }).click()
  await docsDialog.getByRole('button', { name: 'Confirm delete' }).click()
  await docsDialog.getByText(/Deleted resumes \(1\)/).click()
  await docsDialog.getByRole('button', { name: 'Restore' }).click()
  await docsDialog.getByRole('button', { name: 'Renamed Versioned Resume', exact: true }).click()
  await expect(docsDialog).toBeHidden()
  await page.getByRole('button', { name: 'Resume versions' }).click()
  await expect(verDialog.getByRole('link', { name: 'Download PDF' })).toHaveCount(1)
  await verDialog.getByRole('button', { name: 'Close' }).click()

  // Duplicated document starts with an independent empty version history.
  await page.getByRole('button', { name: 'Named resumes' }).click()
  await docsDialog.locator('li').filter({ hasText: 'Renamed Versioned Resume' }).getByRole('button', { name: 'Duplicate' }).click()
  await docsDialog.getByRole('button', { name: 'Renamed Versioned Resume (Copy)', exact: true }).click()
  await expect(docsDialog).toBeHidden()
  await page.getByRole('button', { name: 'Resume versions' }).click()
  await expect(verDialog.getByRole('link', { name: 'Download PDF' })).toHaveCount(0)
  await verDialog.getByRole('button', { name: 'Close' }).click()

  // Imported fixed-slot document starts with an independent empty version history.
  await page.getByRole('button', { name: 'Named resumes' }).click()
  await docsDialog.getByLabel('Imported resume name').fill('Imported Versioned Resume')
  await docsDialog.getByRole('button', { name: 'Import' }).click()
  await expect(docsDialog).toBeHidden()
  await expect(page.getByRole('heading', { name: 'Resume editor — Imported Versioned Resume' })).toBeVisible()
  await page.getByRole('button', { name: 'Resume versions' }).click()
  await expect(verDialog.getByRole('link', { name: 'Download PDF' })).toHaveCount(0)
})

test('named-document portfolio publishing requires synced revision and verifies review binding', async ({ page, drive }) => {
  const { buildRevisionAppProperties, createRevisionEnvelope } = await import('../../src/revisionGraph.js')
  const fixedProfile = { ...exampleProfile, name: 'Fixed Slot Name' }
  drive.seed('resume-portfolio-existing', { schema: 1, profile: fixedProfile })

  const docId = 'cccc1111-1111-4111-8111-111111111111'
  const rev1 = await createRevisionEnvelope({
    documentId: docId,
    revisionId: 'dddd2222-2222-4222-8222-222222222222',
    parentRevisionIds: [],
    op: 'save',
    name: 'Publishable Resume',
    resume: { templateId: 'blocks', appearanceId: 'modern', content: { name: 'Publish Name', blocks: fixedProfile.blocks } },
    portfolio: null,
  })
  const driveFiles = new Map([
    ['rev-1', {
      id: 'rev-1', name: rev1.name, mimeType: 'application/json', parents: ['folder'],
      ownedByMe: true, trashed: false, appProperties: buildRevisionAppProperties(rev1), payload: JSON.stringify(rev1),
    }],
  ])
  let nextId = 1
  await page.route('https://www.googleapis.com/**', async route => {
    const req = route.request()
    const url = new URL(req.url())
    const q = url.searchParams.get('q') || ''
    if (url.pathname === '/drive/v3/files' && q.includes("value='folder'")) {
      return route.fulfill({ json: { incompleteSearch: false, files: [{ id: 'folder', ownedByMe: true }] } })
    }
    if (url.pathname === '/drive/v3/files' && q.includes('folio-document-revision')) {
      return route.fulfill({ json: { incompleteSearch: false, files: [...driveFiles.values()] } })
    }
    if (url.pathname === '/drive/v3/files/generateIds') {
      return route.fulfill({ json: { ids: [`gen-pub-${nextId++}`] } })
    }
    if (url.pathname === '/upload/drive/v3/files' && req.method() === 'POST') {
      const text = req.postDataBuffer().toString('utf8')
      const parts = text.split(/--folio-[^\r\n]+/)
      const meta = JSON.parse(parts[1].split('\r\n\r\n')[1].trim())
      if (meta.appProperties?.kind === 'folio-document-revision') {
        const payload = parts[2].split('\r\n\r\n')[1].trim()
        const rec = { id: meta.id, name: meta.name, mimeType: 'application/json', parents: meta.parents, ownedByMe: true, trashed: false, appProperties: meta.appProperties, payload }
        driveFiles.set(rec.id, rec)
        return route.fulfill({ json: rec })
      }
    }
    if (url.pathname.startsWith('/drive/v3/files/') && req.method() === 'GET') {
      const rec = driveFiles.get(decodeURIComponent(url.pathname.split('/').at(-1)))
      if (rec) {
        if (url.searchParams.get('alt') === 'media') return route.fulfill({ body: rec.payload, contentType: 'application/json' })
        return route.fulfill({ json: rec })
      }
    }
    return route.fallback()
  })
  await page.route('/api/github/**', async route => {
    const url = new URL(route.request().url())
    if (url.pathname.endsWith('/session')) return route.fulfill({ json: { enabled: true, login: 'test-user', installed: true } })
    if (url.pathname.endsWith('/publish')) return route.fulfill({ status: 202, json: { repo: 'folio-portfolio', sha: 'pub-sha-1', repositoryUrl: 'https://github.com/test-user/folio-portfolio' } })
    if (url.pathname.endsWith('/status')) return route.fulfill({ json: { state: 'live', url: 'https://test-user.github.io/folio-portfolio/' } })
    return route.fallback()
  })

  await signIn(page)
  await page.getByRole('button', { name: 'Named resumes' }).click()
  await page.getByRole('dialog', { name: 'Named resumes' }).getByRole('button', { name: 'Publishable Resume' }).click()
  await page.getByRole('navigation', { name: 'Workspace' }).getByRole('link', { name: 'Portfolio' }).click()

  // Upload a portrait to the named document and verify it renders in the portfolio preview.
  const png1x1 = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')
  await page.getByText('Profile photo', { exact: true }).click()
  await page.getByRole('combobox', { name: 'Photo source' }).selectOption('drive')
  await page.getByLabel(/^Upload photo/).setInputFiles({ name: 'photo.png', mimeType: 'image/png', buffer: png1x1 })
  await expect(page.getByRole('status').filter({ hasText: 'Photo saved.' })).toBeVisible()
  await expect(page.frameLocator('iframe[title="Portfolio preview"]').locator('[aria-label="Profile photo"] img')).toBeVisible()
  expect(drive.data(`portfolio-photo-doc-${docId}-original`).length).toBeGreaterThan(0)

  // Edit locally without syncing -> GitHub direct publish is blocked until synced.
  await page.getByRole('navigation', { name: 'Workspace' }).getByRole('link', { name: 'Resume' }).click()
  await page.getByRole('textbox', { name: 'Full name' }).fill('Unsynced Publish Name')
  await page.getByRole('navigation', { name: 'Workspace' }).getByRole('link', { name: 'Portfolio' }).click()
  await page.getByRole('button', { name: 'Publish Portfolio Website' }).click()
  const pubDialog = page.getByRole('dialog', { name: 'Publish Portfolio Website' })
  await pubDialog.getByRole('combobox', { name: 'Destination' }).selectOption('github')
  await pubDialog.getByRole('button', { name: /Review|Publish/i }).click()
  await expect(pubDialog.getByText(/Sync your named resume to Google Drive before publishing/)).toBeVisible()
  await pubDialog.getByRole('button', { name: 'Close' }).click()

  // Sync now -> review and confirm publication succeed.
  await page.getByRole('button', { name: 'Sync now' }).click()
  await expect(page.getByText('Synced to Google Drive.')).toBeVisible()
  await page.getByRole('button', { name: 'Publish Portfolio Website' }).click()
  await pubDialog.getByRole('button', { name: /Review/i }).click()
  await expect(pubDialog.getByText('Profile photo')).toBeVisible()
  await pubDialog.getByRole('button', { name: 'Confirm publication' }).click()
  await expect(pubDialog.getByText(/Publishing|Live/)).toBeVisible()
})
