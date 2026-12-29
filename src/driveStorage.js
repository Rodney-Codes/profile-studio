import {
  buildRevisionAppProperties,
  parseAppPropertyParents,
  revisionKind,
  validateRevisionEnvelope,
  verifyRevisionMetadataConsistency,
} from './revisionGraph.js'
import { createPendingRevisionStore } from './pendingRevisionStore.js'
import { inactiveSessionError } from './accountSession.js'
import { resumeVersionKind } from './resumeHistory.js'

const scope = 'https://www.googleapis.com/auth/drive.file'
const api = 'https://www.googleapis.com/drive/v3'
const uploadApi = 'https://www.googleapis.com/upload/drive/v3'
const fields = 'id,version'
const documentFields = 'id,name,version,mimeType,parents,trashed,ownedByMe,appProperties'
const documentQuery = "trashed = false and 'me' in owners"
const jsonMime = 'application/json'
const driveId = value => typeof value === 'string' && /^[\w-]+$/.test(value)

function isNamedDocument(file, folder) {
  return driveId(file?.id) && typeof file.name === 'string' && file.name.trim()
    && typeof file.version === 'string' && /^\d+$/.test(file.version)
    && file.mimeType === jsonMime && file.ownedByMe === true && file.trashed === false
    && Array.isArray(file.parents) && file.parents.includes(folder) && file.appProperties?.kind === 'folio-document'
    && driveId(file.appProperties.documentId)
}
export const googleClientId = import.meta.env.VITE_GOOGLE_CLIENT_ID
const driveSessionKey = 'folio-google-session'

let googleScript

export function loadGoogleIdentity() {
  if (window.google?.accounts?.oauth2) return Promise.resolve()
  googleScript ??= new Promise((resolve, reject) => {
    const script = document.createElement('script')
    script.src = 'https://accounts.google.com/gsi/client'
    script.async = true
    script.onload = resolve
    script.onerror = () => {
      googleScript = undefined
      script.remove()
      reject(new Error('Sign-in could not load. Check your connection.'))
    }
    document.head.append(script)
  })
  return googleScript
}

export async function connectDrive() {
  const credentials = await new Promise((resolve, reject) => {
    const client = window.google.accounts.oauth2.initTokenClient({
      client_id: googleClientId,
      scope,
      include_granted_scopes: false,
      error_callback: () => reject(new Error('Sign-in did not complete.')),
      callback(result) {
        if (!result.access_token || !window.google.accounts.oauth2.hasGrantedAllScopes(result, scope)) {
          reject(new Error('Grant access to Folio Studio files to connect Google Drive.'))
          return
        }
        resolve({ token: result.access_token, expiresAt: Date.now() + Number(result.expires_in) * 1000 })
      },
    })
    client.requestAccessToken({ prompt: 'select_account' })
  })
  return createDriveStorage(credentials)
}

function savedDriveSession() {
  try {
    const saved = JSON.parse(sessionStorage.getItem(driveSessionKey) ?? 'null')
    if (googleClientId && saved?.clientId === googleClientId && typeof saved.token === 'string' &&
        Number.isFinite(saved.expiresAt) && saved.expiresAt > Date.now()) return saved
  } catch { /* Drive remains available with an in-memory session. */ }
  return null
}

export function hasDriveSession() {
  return Boolean(savedDriveSession())
}

export function clearDriveSession() {
  try { sessionStorage.removeItem(driveSessionKey) }
  catch { /* This browser does not expose tab storage. */ }
}

export async function restoreDriveSession() {
  const saved = savedDriveSession()
  if (!saved) {
    clearDriveSession()
    return null
  }
  return createDriveStorage(saved)
}

export function storageConflict() {
  return Object.assign(new Error('The synced copy changed on another device.'), { code: 'conflict' })
}

async function createDriveStorage({ token, expiresAt }) {
  let folderRequest
  const session = new AbortController()

  async function request(url, init = {}) {
    const response = await fetch(url, {
      ...init, headers: { ...init.headers, Authorization: `Bearer ${token}` },
      signal: AbortSignal.any([session.signal, AbortSignal.timeout(30000)]),
    })
    if (!response.ok) {
      if (response.status === 401) throw Object.assign(new Error('Your session expired. Sign in again to resume syncing.'), { code: 'expired' })
      if (response.status === 412) throw storageConflict()
      throw Object.assign(new Error(`The storage service could not complete the request (${response.status}).`), { status: response.status })
    }
    return response
  }

  async function find(query) {
    const params = new URLSearchParams({ q: `trashed = false and ${query}`, fields: `files(${fields},modifiedTime)`, pageSize: '2' })
    const { files } = await (await request(`${api}/files?${params}`)).json()
    if (files.length > 1) throw new Error('Storage contains more than one copy of this item. Keep the copy you want before syncing.')
    return files[0]
  }

  async function listAll(query, fileFields) {
    const files = new Map()
    const visited = new Set()
    let pageToken
    let restarted = false
    for (;;) {
      const params = new URLSearchParams({ q: query, fields: `nextPageToken,incompleteSearch,files(${fileFields})`, pageSize: '100' })
      if (pageToken) params.set('pageToken', pageToken)
      let page
      try {
        page = await (await request(`${api}/files?${params}`)).json()
      } catch (error) {
        if (!pageToken || error.status !== 400 || restarted) throw error
        restarted = true
        files.clear()
        visited.clear()
        pageToken = undefined
        continue
      }
      if (page.incompleteSearch || !Array.isArray(page.files) || page.files.some(file => !driveId(file?.id))) {
        throw new Error('Drive returned an incomplete document list. Try again.')
      }
      for (const file of page.files) files.set(file.id, file)
      pageToken = page.nextPageToken
      if (pageToken === undefined) return [...files.values()]
      if (typeof pageToken !== 'string' || !pageToken || visited.has(pageToken)) {
        throw new Error('Drive returned an incomplete document list. Try again.')
      }
      visited.add(pageToken)
    }
  }

  function getFolder() {
    folderRequest ??= (async () => {
      const folder = await find("mimeType = 'application/vnd.google-apps.folder' and appProperties has { key='folio' and value='folder' }")
      if (folder) return folder.id
      const created = await request(`${api}/files?fields=id`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: 'Folio Studio', mimeType: 'application/vnd.google-apps.folder',
          appProperties: { folio: 'folder' }, parents: ['root'],
        }),
      })
      return (await created.json()).id
    })().catch(error => { folderRequest = undefined; throw error })
    return folderRequest
  }

  async function locate(key) {
    const folder = await getFolder()
    return { folder, file: await find(`'${folder}' in parents and appProperties has { key='folio' and value='${key}' }`) }
  }

  function locatePhoto(draft, variant) {
    return locate(`portfolio-photo-${draft}-${variant}`)
  }

  async function upload(key, name, media, folder, file, etag) {
    const boundary = `folio-${crypto.randomUUID()}`
    const metadata = file ? {} : { name, parents: [folder], appProperties: { folio: key } }
    const body = new Blob([
      `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n`,
      `--${boundary}\r\nContent-Type: ${media.type}\r\n\r\n`, media, `\r\n--${boundary}--\r\n`,
    ])
    return request(`${uploadApi}/files${file ? `/${encodeURIComponent(file.id)}` : ''}?uploadType=multipart&fields=${fields}`, {
      method: file ? 'PATCH' : 'POST',
      headers: { 'Content-Type': `multipart/related; boundary=${boundary}`, ...(etag ? { 'If-Match': etag } : {}) },
      body,
    })
  }

  const { user } = await (await request(`${api}/about?fields=user(permissionId,displayName,emailAddress)`)).json()
  if (!user?.permissionId) throw new Error('The storage service could not identify this account.')
  const maxCacheEntries = 50
  const maxCacheBytes = 1024 * 1024
  const maxCacheEntryBytes = 256 * 1024
  const immutableCache = new Map()
  let immutableCacheBytes = 0
  function evictCacheEntry(fileId) {
    const existing = immutableCache.get(fileId)
    if (!existing) return
    immutableCacheBytes -= existing.bytes
    immutableCache.delete(fileId)
  }
  function cacheImmutable(fileId, envelope) {
    if (!driveId(fileId) || !envelope || typeof envelope !== 'object') return
    const json = JSON.stringify(envelope)
    const bytes = new TextEncoder().encode(json).byteLength
    if (bytes > maxCacheEntryBytes) return
    evictCacheEntry(fileId)
    while (immutableCache.size > 0 && (immutableCache.size >= maxCacheEntries || immutableCacheBytes + bytes > maxCacheBytes)) {
      evictCacheEntry(immutableCache.keys().next().value)
    }
    immutableCache.set(fileId, { json, bytes })
    immutableCacheBytes += bytes
  }

  return {
    user,
    expiresAt,
    close: () => {
      immutableCache.clear()
      immutableCacheBytes = 0
      session.abort()
    },
    rememberSession() {
      if (!(expiresAt > Date.now())) return
      try { sessionStorage.setItem(driveSessionKey, JSON.stringify({ token, expiresAt, clientId: googleClientId })) }
      catch { /* Leave this connection in memory if tab storage is unavailable. */ }
    },
    async listNamedDocuments({ includeRevisions = false } = {}) {
      const folders = await listAll(`${documentQuery} and mimeType = 'application/vnd.google-apps.folder' and appProperties has { key='folio' and value='folder' }`, 'id,ownedByMe')
      if (folders.length > 1 || folders.some(folder => folder.ownedByMe !== true)) {
        throw new Error('The Folio Studio Drive folder could not be identified safely.')
      }
      if (!folders.length) return { documents: [], unavailable: 0, folder: null, revisionRecords: [] }
      const folder = folders[0].id
      const kindFilter = includeRevisions
        ? `(appProperties has { key='kind' and value='folio-document' } or appProperties has { key='kind' and value='${revisionKind}' })`
        : "appProperties has { key='kind' and value='folio-document' }"
      const entries = await listAll(`${documentQuery} and '${folder}' in parents and mimeType = '${jsonMime}' and ${kindFilter}`, documentFields)
      const legacyEntries = entries.filter(file => file.appProperties?.kind === 'folio-document')
      const counts = new Map()
      for (const file of legacyEntries) {
        const id = file.appProperties?.documentId
        if (driveId(id)) counts.set(id, (counts.get(id) ?? 0) + 1)
      }
      const documents = legacyEntries.filter(file => isNamedDocument(file, folder) && counts.get(file.appProperties.documentId) === 1)
        .map(file => ({ fileId: file.id, documentId: file.appProperties.documentId, name: file.name, folder }))
      const revisionRecords = []
      if (includeRevisions) {
        for (const file of entries.filter(file => file.appProperties?.kind === revisionKind)) {
          const props = file.appProperties
          const parsedParents = parseAppPropertyParents(props)
          if (!driveId(file?.id) || file.ownedByMe !== true || file.trashed !== false
            || file.mimeType !== jsonMime || typeof file.name !== 'string' || !file.name.trim()
            || !Array.isArray(file.parents) || !file.parents.includes(folder)
            || !driveId(props?.documentId) || !driveId(props?.revisionId)
            || (!parsedParents.overflow && !Array.isArray(parsedParents.parentRevisionIds))) {
            revisionRecords.push({
              fileId: file?.id ?? null, documentId: props?.documentId ?? null, revisionId: props?.revisionId ?? null,
              op: props?.op ?? null, parentRevisionIds: null, malformed: true,
            })
            continue
          }
          let parentRevisionIds = parsedParents.parentRevisionIds
          if (parsedParents.overflow) {
            try {
              const envelope = await (await request(`${api}/files/${encodeURIComponent(file.id)}?alt=media`)).json()
              const validation = await validateRevisionEnvelope(envelope)
              const metaError = validation.valid ? verifyRevisionMetadataConsistency(file, envelope) : validation.reason
              if (metaError) {
                revisionRecords.push({ fileId: file.id, documentId: props.documentId, revisionId: props.revisionId, op: props.op, parentRevisionIds: null, malformed: true })
                continue
              }
              parentRevisionIds = envelope.parentRevisionIds
            } catch (error) {
              if (error.code === 'expired') throw error
              revisionRecords.push({
                fileId: file.id, documentId: props.documentId, revisionId: props.revisionId,
                op: props.op, name: file.name, revisionHash: props.revisionHash, parentRevisionIds: null, unavailable: true, file,
              })
              continue
            }
          }
          revisionRecords.push({
            fileId: file.id, documentId: props.documentId, revisionId: props.revisionId,
            op: props.op, ...(props.op === 'checkpoint' ? { checkpointOf: props.checkpointOf } : {}),
            name: file.name, revisionHash: props.revisionHash, parentRevisionIds, file,
          })
        }
      }
      return { documents, unavailable: legacyEntries.length - documents.length, folder, revisionRecords }
    },
    async readNamedDocument(entry) {
      const { fileId, folder, documentId } = entry
      if (![fileId, folder, documentId].every(driveId)) throw new Error('This document is unavailable.')
      const metadata = await (await request(`${api}/files/${fileId}?fields=${documentFields}`)).json()
      if (!isNamedDocument(metadata, folder) || metadata.id !== fileId || metadata.appProperties.documentId !== documentId) {
        throw new Error('This document is unavailable. Refresh the list and try again.')
      }
      const data = await (await request(`${api}/files/${fileId}?alt=media`)).json()
      return { name: metadata.name, data }
    },
    async listRevisionDocuments({ documentId } = {}) {
      if (documentId !== undefined && !driveId(documentId)) {
        throw new Error('Invalid document identity.')
      }
      const folders = await listAll(`${documentQuery} and mimeType = 'application/vnd.google-apps.folder' and appProperties has { key='folio' and value='folder' }`, 'id,ownedByMe')
      if (folders.length > 1 || folders.some(folder => folder.ownedByMe !== true)) {
        throw new Error('The Folio Studio Drive folder could not be identified safely.')
      }
      if (!folders.length) return { folder: null, records: [] }
      const folder = folders[0].id
      const docFilter = documentId ? ` and appProperties has { key='documentId' and value='${documentId}' }` : ''
      const entries = await listAll(
        `${documentQuery} and '${folder}' in parents and mimeType = '${jsonMime}' and appProperties has { key='kind' and value='${revisionKind}' }${docFilter}`,
        documentFields,
      )
      const records = []
      for (const file of entries) {
        const props = file.appProperties
        const parsedParents = parseAppPropertyParents(props)
        if (!driveId(file?.id) || file.ownedByMe !== true || file.trashed !== false
          || file.mimeType !== jsonMime || typeof file.name !== 'string' || !file.name.trim()
          || !Array.isArray(file.parents) || !file.parents.includes(folder)
          || props?.kind !== revisionKind || !driveId(props.documentId) || !driveId(props.revisionId)
          || (!parsedParents.overflow && !Array.isArray(parsedParents.parentRevisionIds))) {
          records.push({
            fileId: file?.id ?? null,
            documentId: props?.documentId ?? null,
            revisionId: props?.revisionId ?? null,
            op: props?.op ?? null,
            parentRevisionIds: null,
            malformed: true,
          })
          continue
        }
        let parentRevisionIds = parsedParents.parentRevisionIds
        if (parsedParents.overflow) {
          try {
            const envelope = await (await request(`${api}/files/${encodeURIComponent(file.id)}?alt=media`)).json()
            const validation = await validateRevisionEnvelope(envelope)
            const metaError = validation.valid ? verifyRevisionMetadataConsistency(file, envelope) : validation.reason
            if (metaError) {
              records.push({
                fileId: file.id, documentId: props.documentId, revisionId: props.revisionId,
                op: props.op, parentRevisionIds: null, malformed: true,
              })
              continue
            }
            parentRevisionIds = envelope.parentRevisionIds
          } catch (error) {
            if (error.code === 'expired') throw error
            records.push({
              fileId: file.id, documentId: props.documentId, revisionId: props.revisionId,
              op: props.op, name: file.name, revisionHash: props.revisionHash,
              parentRevisionIds: null, unavailable: true, file,
            })
            continue
          }
        }
        records.push({
          fileId: file.id,
          documentId: props.documentId,
          revisionId: props.revisionId,
          op: props.op,
          ...(props.op === 'checkpoint' ? { checkpointOf: props.checkpointOf } : {}),
          name: file.name,
          revisionHash: props.revisionHash,
          parentRevisionIds,
          file,
        })
      }
      return { folder, records }
    },
    async readRevisionRecord(fileMeta, expectedFolder) {
      let folder = expectedFolder
      if (!driveId(folder)) {
        const folders = await listAll(`${documentQuery} and mimeType = 'application/vnd.google-apps.folder' and appProperties has { key='folio' and value='folder' }`, 'id,ownedByMe')
        if (folders.length !== 1 || folders[0].ownedByMe !== true) {
          throw new Error('The Folio Studio Drive folder could not be identified safely.')
        }
        folder = folders[0].id
      }
      if (!driveId(fileMeta?.id) || fileMeta.ownedByMe !== true || fileMeta.trashed !== false
        || fileMeta.mimeType !== jsonMime || !Array.isArray(fileMeta.parents) || !fileMeta.parents.includes(folder)) {
        throw new Error('This revision is unavailable.')
      }
      const cached = immutableCache.get(fileMeta.id)
      if (cached) {
        const envelope = JSON.parse(cached.json)
        const metaError = verifyRevisionMetadataConsistency(fileMeta, envelope)
        if (metaError) {
          evictCacheEntry(fileMeta.id)
          throw new Error(metaError)
        }
        return { file: fileMeta, envelope }
      }
      const envelope = await (await request(`${api}/files/${encodeURIComponent(fileMeta.id)}?alt=media`)).json()
      const validation = await validateRevisionEnvelope(envelope)
      if (!validation.valid) throw new Error(validation.reason)
      const metaError = verifyRevisionMetadataConsistency(fileMeta, envelope)
      if (metaError) throw new Error(metaError)
      cacheImmutable(fileMeta.id, envelope)
      return { file: fileMeta, envelope }
    },
    async reconcilePendingRevision(documentId, pendingStore = createPendingRevisionStore(), { retryOn404 = true, assertSessionActive } = {}) {
      if (typeof assertSessionActive !== 'function') throw inactiveSessionError()
      assertSessionActive()
      if (!driveId(documentId)) throw new Error('Invalid document identity.')
      const pending = pendingStore.read(user.permissionId, documentId)
      if (!pending) return null

      let expectedEnvelope
      try { expectedEnvelope = JSON.parse(pending.envelopeJson) }
      catch { throw Object.assign(new Error('Corrupted pending revision payload.'), { code: 'corrupted-pending' }) }
      const pendingValidation = await validateRevisionEnvelope(expectedEnvelope)
      if (!pendingValidation.valid) {
        throw Object.assign(new Error(pendingValidation.reason), { code: 'corrupted-pending' })
      }
      if (pending.documentId !== expectedEnvelope.documentId || pending.revisionId !== expectedEnvelope.revisionId
        || pending.revisionHash !== expectedEnvelope.revisionHash || pending.contentHash !== expectedEnvelope.contentHash
        || pending.name !== expectedEnvelope.name
        || verifyRevisionMetadataConsistency({ name: pending.name, appProperties: pending.appProperties }, expectedEnvelope) !== null) {
        throw Object.assign(new Error('Pending revision metadata does not match its payload.'), { code: 'corrupted-pending' })
      }

      const folder = await getFolder()
      const metaResponse = await fetch(`${api}/files/${encodeURIComponent(pending.fileId)}?fields=${documentFields}`, {
        headers: { Authorization: `Bearer ${token}` },
        signal: AbortSignal.any([session.signal, AbortSignal.timeout(30000)]),
      })
      if (metaResponse.status === 401) throw Object.assign(new Error('Your session expired. Sign in again to resume syncing.'), { code: 'expired' })
      if (metaResponse.status === 404) {
        if (!retryOn404) throw new Error('Pending revision was not found on Drive. Retry saving.')
        assertSessionActive()
        const boundary = `folio-${crypto.randomUUID()}`
        const metadata = {
          id: pending.fileId,
          name: pending.name,
          mimeType: jsonMime,
          parents: [folder],
          appProperties: pending.appProperties,
        }
        const body = new Blob([
          `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n`,
          `--${boundary}\r\nContent-Type: ${jsonMime}\r\n\r\n${pending.envelopeJson}\r\n--${boundary}--\r\n`,
        ])
        const retryResponse = await fetch(`${uploadApi}/files?uploadType=multipart&fields=${documentFields}`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}`, 'Content-Type': `multipart/related; boundary=${boundary}` },
          body,
          signal: AbortSignal.any([session.signal, AbortSignal.timeout(30000)]),
        })
        if (retryResponse.status === 401) throw Object.assign(new Error('Your session expired. Sign in again to resume syncing.'), { code: 'expired' })
        if (retryResponse.status === 409) return this.reconcilePendingRevision(documentId, pendingStore, { retryOn404: false, assertSessionActive })
        if (!retryResponse.ok) throw new Error(`The storage service could not complete the request (${retryResponse.status}).`)
        const retried = await retryResponse.json()
        if (retried.id !== pending.fileId || retried.ownedByMe !== true || retried.trashed !== false
          || retried.mimeType !== jsonMime || !Array.isArray(retried.parents) || !retried.parents.includes(folder)
          || verifyRevisionMetadataConsistency(retried, expectedEnvelope) !== null) {
          throw Object.assign(new Error('The reserved Drive file contains mismatched content.'), { code: 'revision-mismatch' })
        }
        assertSessionActive?.()
        pendingStore.clear(user.permissionId, documentId)
        return { status: 'retried', file: retried, envelope: expectedEnvelope }
      }
      if (!metaResponse.ok) throw new Error(`The storage service could not complete the request (${metaResponse.status}).`)
      const file = await metaResponse.json()
      if (file.trashed === true) {
        throw Object.assign(new Error('The reserved revision file is in Trash and cannot be overwritten.'), { code: 'trashed-revision' })
      }
      if (file.id !== pending.fileId || file.ownedByMe !== true || file.mimeType !== jsonMime
        || !Array.isArray(file.parents) || !file.parents.includes(folder)
        || verifyRevisionMetadataConsistency(file, expectedEnvelope) !== null) {
        throw Object.assign(new Error('The reserved Drive file contains mismatched content.'), { code: 'revision-mismatch' })
      }
      const envelope = await (await request(`${api}/files/${encodeURIComponent(pending.fileId)}?alt=media`)).json()
      const validation = await validateRevisionEnvelope(envelope)
      const metaError = validation.valid ? verifyRevisionMetadataConsistency(file, envelope) : validation.reason
      if (metaError || envelope.revisionHash !== pending.revisionHash) {
        throw Object.assign(new Error(metaError || 'The reserved Drive file contains mismatched content.'), { code: 'revision-mismatch' })
      }
      assertSessionActive?.()
      pendingStore.clear(user.permissionId, documentId)
      return { status: 'reconciled', file, envelope }
    },
    async writeImmutableRevision({ documentId, envelope, pendingStore = createPendingRevisionStore(), assertSessionActive } = {}) {
      if (typeof assertSessionActive !== 'function') throw inactiveSessionError()
      assertSessionActive()
      if (!driveId(documentId)) throw new Error('Invalid document identity.')
      pendingStore.assertAvailable()
      const validation = await validateRevisionEnvelope(envelope)
      if (!validation.valid) throw new Error(validation.reason)
      if (envelope.documentId !== documentId) throw new Error('Revision documentId mismatch.')
      if (pendingStore.read(user.permissionId, documentId)) {
        throw new Error('A pending revision write must be reconciled before saving a new revision.')
      }
      const folder = await getFolder()
      const generated = await (await request(`${api}/files/generateIds?count=1&space=drive&type=files`)).json()
      const reservedId = generated.ids?.[0]
      if (!driveId(reservedId)) throw new Error('Could not reserve a Drive file ID.')

      const appProperties = buildRevisionAppProperties(envelope)
      const envelopeJson = JSON.stringify(envelope)
      assertSessionActive?.()
      pendingStore.save({
        account: user.permissionId,
        documentId,
        revisionId: envelope.revisionId,
        fileId: reservedId,
        revisionHash: envelope.revisionHash,
        contentHash: envelope.contentHash,
        name: envelope.name,
        appProperties,
        envelopeJson,
      })

      const boundary = `folio-${crypto.randomUUID()}`
      const metadata = {
        id: reservedId,
        name: envelope.name,
        mimeType: jsonMime,
        parents: [folder],
        appProperties,
      }
      const body = new Blob([
        `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n`,
        `--${boundary}\r\nContent-Type: ${jsonMime}\r\n\r\n${envelopeJson}\r\n--${boundary}--\r\n`,
      ])
      let response
      try {
        response = await fetch(`${uploadApi}/files?uploadType=multipart&fields=${documentFields}`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}`, 'Content-Type': `multipart/related; boundary=${boundary}` },
          body,
          signal: AbortSignal.any([session.signal, AbortSignal.timeout(30000)]),
        })
      } catch {
        return this.reconcilePendingRevision(documentId, pendingStore, { retryOn404: true, assertSessionActive })
      }
      if (response.status === 401) throw Object.assign(new Error('Your session expired. Sign in again to resume syncing.'), { code: 'expired' })
      if (response.status === 409 || response.status >= 500) {
        return this.reconcilePendingRevision(documentId, pendingStore, { retryOn404: true, assertSessionActive })
      }
      if (!response.ok) throw new Error(`The storage service could not complete the request (${response.status}).`)
      const created = await response.json()
      if (created.id !== reservedId || created.ownedByMe !== true || created.trashed !== false
        || created.mimeType !== jsonMime || !Array.isArray(created.parents) || !created.parents.includes(folder)
        || verifyRevisionMetadataConsistency(created, envelope) !== null) {
        return this.reconcilePendingRevision(documentId, pendingStore, { retryOn404: false, assertSessionActive })
      }
      assertSessionActive?.()
      cacheImmutable(created.id, envelope)
      pendingStore.clear(user.permissionId, documentId)
      return { status: 'created', file: created, envelope }
    },
    async listNamedDocumentVersions(documentId, { limit = 5 } = {}) {
      if (!driveId(documentId)) throw new Error('Invalid document identifier.')
      const folders = await listAll(`${documentQuery} and mimeType = 'application/vnd.google-apps.folder' and appProperties has { key='folio' and value='folder' }`, 'id,ownedByMe')
      if (folders.length > 1 || folders.some(folder => folder.ownedByMe !== true)) {
        throw new Error('The Folio Studio Drive folder could not be identified safely.')
      }
      if (!folders.length) return []
      const folder = folders[0].id
      const entries = await listAll(
        `${documentQuery} and '${folder}' in parents and mimeType = '${jsonMime}' and appProperties has { key='kind' and value='${resumeVersionKind}' } and appProperties has { key='documentId' and value='${documentId}' }`,
        documentFields,
      )
      const validFiles = entries.filter(file => {
        const props = file?.appProperties
        return driveId(file?.id)
          && file.ownedByMe === true
          && file.trashed === false
          && file.mimeType === jsonMime
          && Array.isArray(file.parents) && file.parents.includes(folder)
          && props?.kind === resumeVersionKind
          && props?.documentId === documentId
          && typeof props?.versionId === 'string' && props.versionId.length > 0
          && Number.isFinite(Date.parse(props?.savedAt))
      }).sort((a, b) => Date.parse(b.appProperties.savedAt) - Date.parse(a.appProperties.savedAt)
        || b.appProperties.versionId.localeCompare(a.appProperties.versionId)
        || b.id.localeCompare(a.id))
      const versions = []
      for (const file of validFiles) {
        if (versions.length >= limit) break
        try {
          const response = await request(`${api}/files/${encodeURIComponent(file.id)}?alt=media`)
          const data = await response.json()
          if (data?.schema === 1
            && data?.kind === resumeVersionKind
            && data?.documentId === documentId
            && data?.id === file.appProperties.versionId
            && Number.isFinite(Date.parse(data?.savedAt))
            && /^data:application\/pdf;base64,[a-z0-9+/]+=*$/i.test(data?.pdf ?? '')
            && typeof data?.snapshot?.name === 'string'
            && Array.isArray(data?.snapshot?.blocks)) {
            versions.push({ id: data.id, savedAt: data.savedAt, pdf: data.pdf, snapshot: data.snapshot })
          }
        } catch (error) {
          if (error?.code === 'expired') throw error
        }
      }
      return versions
    },
    async writeNamedDocumentVersion({ documentId, version, assertSessionActive } = {}) {
      if (typeof assertSessionActive !== 'function') throw new Error('Session authority verification is required.')
      assertSessionActive()
      if (!driveId(documentId)) throw new Error('Invalid document identifier.')
      if (!version || typeof version.id !== 'string' || !version.id
        || !Number.isFinite(Date.parse(version.savedAt))
        || !/^data:application\/pdf;base64,[a-z0-9+/]+=*$/i.test(version.pdf ?? '')
        || typeof version.snapshot?.name !== 'string'
        || !Array.isArray(version.snapshot?.blocks)) {
        throw new Error('The resume version payload is invalid.')
      }
      const folder = await getFolder()
      assertSessionActive()
      const generated = await (await request(`${api}/files/generateIds?count=1&space=drive&type=files`)).json()
      const reservedId = Array.isArray(generated?.ids) && generated.ids.length === 1 ? generated.ids[0] : null
      if (!driveId(reservedId)) throw new Error('Google Drive did not return a valid file identifier.')
      assertSessionActive()
      const payload = {
        schema: 1,
        kind: resumeVersionKind,
        documentId,
        id: version.id,
        savedAt: version.savedAt,
        pdf: version.pdf,
        snapshot: version.snapshot,
      }
      const metadata = {
        id: reservedId,
        name: `folio-version-${documentId}-${version.id}.json`,
        mimeType: jsonMime,
        parents: [folder],
        appProperties: {
          kind: resumeVersionKind,
          documentId,
          versionId: version.id,
          savedAt: version.savedAt,
        },
      }
      const boundary = `folio-${crypto.randomUUID()}`
      const body = new Blob([
        `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n`,
        `--${boundary}\r\nContent-Type: ${jsonMime}\r\n\r\n${JSON.stringify(payload)}\r\n--${boundary}--\r\n`,
      ])
      const response = await request(`${uploadApi}/files?uploadType=multipart&fields=${documentFields}`, {
        method: 'POST',
        headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
        body,
      })
      const created = await response.json()
      if (created.id !== reservedId || created.ownedByMe !== true || created.trashed !== false
        || created.mimeType !== jsonMime || !Array.isArray(created.parents) || !created.parents.includes(folder)
        || created.appProperties?.kind !== resumeVersionKind
        || created.appProperties?.documentId !== documentId
        || created.appProperties?.versionId !== version.id) {
        throw new Error('Google Drive could not verify the saved resume version.')
      }
      return created
    },
    async pruneNamedDocumentVersions(documentId, { keepCount = 5, assertSessionActive } = {}) {
      if (typeof assertSessionActive !== 'function') throw inactiveSessionError()
      assertSessionActive()
      if (!driveId(documentId)) throw new Error('Invalid document identifier.')
      const folders = await listAll(`${documentQuery} and mimeType = 'application/vnd.google-apps.folder' and appProperties has { key='folio' and value='folder' }`, 'id,ownedByMe')
      if (folders.length !== 1 || folders[0].ownedByMe !== true) {
        throw new Error('The Folio Studio Drive folder could not be identified safely.')
      }
      const folder = folders[0].id
      const entries = await listAll(
        `${documentQuery} and '${folder}' in parents and mimeType = '${jsonMime}' and appProperties has { key='kind' and value='${resumeVersionKind}' } and appProperties has { key='documentId' and value='${documentId}' }`,
        documentFields,
      )
      const validFiles = entries.filter(file => {
        const props = file?.appProperties
        return driveId(file?.id)
          && file.ownedByMe === true
          && file.trashed === false
          && file.mimeType === jsonMime
          && Array.isArray(file.parents) && file.parents.includes(folder)
          && props?.kind === resumeVersionKind
          && props?.documentId === documentId
          && typeof props?.versionId === 'string' && props.versionId.length > 0
          && Number.isFinite(Date.parse(props?.savedAt))
      }).sort((a, b) => Date.parse(b.appProperties.savedAt) - Date.parse(a.appProperties.savedAt)
        || b.appProperties.versionId.localeCompare(a.appProperties.versionId)
        || b.id.localeCompare(a.id))

      let kept = 0
      let cutoffIndex = -1
      for (let i = 0; i < validFiles.length; i++) {
        const file = validFiles[i]
        try {
          const response = await request(`${api}/files/${encodeURIComponent(file.id)}?alt=media`)
          const data = await response.json()
          if (data?.schema === 1
            && data?.kind === resumeVersionKind
            && data?.documentId === documentId
            && data?.id === file.appProperties.versionId
            && Number.isFinite(Date.parse(data?.savedAt))
            && /^data:application\/pdf;base64,[a-z0-9+/]+=*$/i.test(data?.pdf ?? '')
            && typeof data?.snapshot?.name === 'string'
            && Array.isArray(data?.snapshot?.blocks)) {
            kept++
            if (kept >= keepCount) {
              cutoffIndex = i
              break
            }
          }
        } catch (error) {
          if (error?.code === 'expired') throw error
        }
      }
      if (kept < keepCount || cutoffIndex === -1) return { trashedCount: 0 }
      let trashedCount = 0
      for (const oldFile of validFiles.slice(cutoffIndex + 1)) {
        assertSessionActive()
        await request(`${api}/files/${encodeURIComponent(oldFile.id)}?fields=id,trashed`, {
          method: 'PATCH',
          headers: { 'Content-Type': jsonMime },
          body: JSON.stringify({ trashed: true }),
        })
        trashedCount++
      }
      return { trashedCount }
    },
    async trashNamedDocumentAssets(documentId, { tombstoneFileIds = new Set(), assertSessionActive } = {}) {
      if (typeof assertSessionActive !== 'function') throw inactiveSessionError()
      assertSessionActive()
      if (!driveId(documentId)) throw new Error('Invalid document identifier.')
      const folders = await listAll(`${documentQuery} and mimeType = 'application/vnd.google-apps.folder' and appProperties has { key='folio' and value='folder' }`, 'id,ownedByMe')
      if (folders.length > 1 || folders.some(folder => folder.ownedByMe !== true)) {
        throw new Error('The Folio Studio Drive folder could not be identified safely.')
      }
      if (!folders.length) return { trashedCount: 0 }
      const folder = folders[0].id
      const photoOrig = `portfolio-photo-doc-${documentId}-original`
      const photoCut = `portfolio-photo-doc-${documentId}-cutout`
      const query = `${documentQuery} and '${folder}' in parents and (`
        + `appProperties has { key='documentId' and value='${documentId}' }`
        + ` or appProperties has { key='folio' and value='${photoOrig}' }`
        + ` or appProperties has { key='folio' and value='${photoCut}' })`
      const files = await listAll(query, documentFields)
      const eligible = files.filter(file => {
        if (!driveId(file?.id) || file.ownedByMe !== true || file.trashed !== false
          || !Array.isArray(file.parents) || !file.parents.includes(folder)) return false
        const props = file.appProperties
        if (file.mimeType === jsonMime && (props?.kind === revisionKind || props?.kind === resumeVersionKind)) {
          return props?.documentId === documentId
        }
        if (file.mimeType === 'image/webp') {
          return props?.folio === photoOrig || props?.folio === photoCut
        }
        return false
      })
      const isTombstoneFile = file => tombstoneFileIds.has(file.id) || file.appProperties?.op === 'tombstone'
      const ordered = [
        ...eligible.filter(file => !isTombstoneFile(file)),
        ...eligible.filter(file => isTombstoneFile(file)),
      ]
      let trashedCount = 0
      for (const file of ordered) {
        assertSessionActive()
        await request(`${api}/files/${encodeURIComponent(file.id)}?fields=id,trashed`, {
          method: 'PATCH',
          headers: { 'Content-Type': jsonMime },
          body: JSON.stringify({ trashed: true }),
        })
        evictCacheEntry(file.id)
        trashedCount++
      }
      return { trashedCount }
    },
    async trashRevisionFiles(documentId, fileIds, { assertSessionActive } = {}) {
      if (typeof assertSessionActive !== 'function') throw inactiveSessionError()
      assertSessionActive()
      if (!driveId(documentId)) throw new Error('Invalid document identifier.')
      const orderedIds = (fileIds ?? []).filter(driveId)
      if (!orderedIds.length) return { trashedCount: 0 }
      const folders = await listAll(`${documentQuery} and mimeType = 'application/vnd.google-apps.folder' and appProperties has { key='folio' and value='folder' }`, 'id,ownedByMe')
      if (folders.length !== 1 || folders[0].ownedByMe !== true) {
        throw new Error('The Folio Studio Drive folder could not be identified safely.')
      }
      const folder = folders[0].id
      const entries = await listAll(
        `${documentQuery} and '${folder}' in parents and mimeType = '${jsonMime}' and appProperties has { key='kind' and value='${revisionKind}' } and appProperties has { key='documentId' and value='${documentId}' }`,
        documentFields,
      )
      const byId = new Map()
      for (const file of entries) {
        if (driveId(file?.id)) byId.set(file.id, file)
      }
      let trashedCount = 0
      const seen = new Set()
      for (const fileId of orderedIds) {
        if (seen.has(fileId)) continue
        seen.add(fileId)
        const file = byId.get(fileId)
        if (!file || file.ownedByMe !== true || file.trashed !== false
          || file.mimeType !== jsonMime || !Array.isArray(file.parents) || !file.parents.includes(folder)
          || file.appProperties?.kind !== revisionKind || file.appProperties?.documentId !== documentId) continue
        assertSessionActive()
        await request(`${api}/files/${encodeURIComponent(file.id)}?fields=id,trashed`, {
          method: 'PATCH',
          headers: { 'Content-Type': jsonMime },
          body: JSON.stringify({ trashed: true }),
        })
        evictCacheEntry(file.id)
        trashedCount++
      }
      return { trashedCount }
    },
    async read(key) {
      const { file } = await locate(key)
      if (!file) return null
      const response = await request(`${api}/files/${file.id}?alt=media`)
      return { ...file, data: await response.json(), etag: response.headers.get('ETag') }
    },
    async write(key, data, expected) {
      const { folder, file } = await locate(key)
      if ((file?.id ?? null) !== (expected?.id ?? null) || file?.version !== expected?.version) throw storageConflict()

      const response = await upload(key, `${key}.json`, new Blob([JSON.stringify(data)], { type: 'application/json' }), folder, file, expected?.etag)
      return { ...await response.json(), data, etag: response.headers.get('ETag') }
    },
    async writePhoto(draft, image, variant = 'original') {
      const key = `portfolio-photo-${draft}-${variant}`
      const { folder, file } = await locate(key)
      return (await upload(key, `${key}.webp`, image, folder, file)).json()
    },
    async readPhoto(draft, id, variant = 'original') {
      const { file } = await locatePhoto(draft, variant)
      if (file?.id !== id) throw new Error('The saved profile photo is unavailable.')
      return (await request(`${api}/files/${encodeURIComponent(id)}?alt=media`)).blob()
    },
    async findSavedPhoto(draft) {
      const [{ file: original }, { file: cutout }] = await Promise.all([
        locatePhoto(draft, 'original'), locatePhoto(draft, 'cutout'),
      ])
      const reference = file => ({ id: file.id, version: file.version })
      if (!original) return cutout ? { driveCutout: reference(cutout) } : null
      return {
        upload: reference(original),
        // A cutout created before a replacement portrait belongs to the previous image.
        ...(cutout && Date.parse(cutout.modifiedTime) >= Date.parse(original.modifiedTime) && { driveCutout: reference(cutout) }),
      }
    },
  }
}
