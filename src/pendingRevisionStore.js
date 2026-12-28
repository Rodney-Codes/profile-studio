const pendingPrefix = 'folio-pending-rev:'
const validId = /^[\w-]{1,128}$/
const validSha256 = /^[a-f0-9]{64}$/

function defaultStorage() {
  try { return globalThis.localStorage ?? null }
  catch { return null }
}

export function pendingRevisionKey(account, documentId) {
  return `${pendingPrefix}${account}:${documentId}`
}

function isValidPendingRecord(record, account, documentId) {
  return Boolean(record)
    && typeof record === 'object'
    && !Array.isArray(record)
    && record.account === account
    && record.documentId === documentId
    && validId.test(record.fileId ?? '')
    && validId.test(record.revisionId ?? '')
    && validSha256.test(record.revisionHash ?? '')
    && (record.contentHash === null || validSha256.test(record.contentHash ?? ''))
    && typeof record.name === 'string' && Boolean(record.name.trim())
    && Boolean(record.appProperties) && typeof record.appProperties === 'object' && !Array.isArray(record.appProperties)
    && typeof record.envelopeJson === 'string'
}

/**
 * Durable local store for exact pending immutable revision payloads before Drive creation.
 * Fails closed on corrupted existing records and never overwrites unresolved pending writes.
 */
export function createPendingRevisionStore(storage = defaultStorage()) {
  function requireStorage() {
    if (!storage) throw new Error('Local pending-write storage is unavailable.')
    return storage
  }

  return {
    assertAvailable() {
      requireStorage()
    },
    read(account, documentId) {
      if (!validId.test(account ?? '') || !validId.test(documentId ?? '')) {
        throw Object.assign(new Error('Invalid pending-write account or document identity.'), { code: 'invalid-pending' })
      }
      const store = requireStorage()
      let raw
      try {
        raw = store.getItem(pendingRevisionKey(account, documentId))
      } catch {
        throw new Error('Local pending-write storage could not be read.')
      }
      if (raw === null) return null
      let parsed
      try {
        parsed = JSON.parse(raw)
      } catch {
        throw Object.assign(new Error('Corrupted pending revision record cannot be parsed.'), { code: 'corrupted-pending', raw })
      }
      if (!isValidPendingRecord(parsed, account, documentId)) {
        throw Object.assign(new Error('Corrupted or invalid pending revision record.'), { code: 'corrupted-pending', raw })
      }
      return parsed
    },
    save(record) {
      const store = requireStorage()
      if (!isValidPendingRecord(record, record?.account, record?.documentId)) {
        throw new Error('Invalid pending revision record.')
      }
      const key = pendingRevisionKey(record.account, record.documentId)
      let existing = null
      try {
        existing = store.getItem(key)
      } catch {
        throw new Error('Local pending-write storage could not be checked.')
      }
      if (existing !== null) {
        throw Object.assign(new Error('An unresolved or corrupted pending revision already exists for this document.'), { code: 'pending-exists' })
      }
      try {
        store.setItem(key, JSON.stringify({
          account: record.account,
          documentId: record.documentId,
          revisionId: record.revisionId,
          fileId: record.fileId,
          revisionHash: record.revisionHash,
          contentHash: record.contentHash ?? null,
          name: record.name,
          appProperties: record.appProperties,
          envelopeJson: record.envelopeJson,
        }))
      } catch {
        throw new Error('Could not persist pending revision locally before uploading.')
      }
    },
    clear(account, documentId) {
      if (!account || !documentId || !storage) return
      try { storage.removeItem(pendingRevisionKey(account, documentId)) }
      catch { /* Clearing best-effort after confirmed remote write. */ }
    },
  }
}
