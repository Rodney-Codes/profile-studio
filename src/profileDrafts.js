import { loadProfile } from './templates'
import { compileResumeSections } from './resumeModel'

const blankDefaults = {
  blankDraft: true,
  name: '',
  email: '',
  phone: '',
  linkedin: '',
  details: [],
  blocks: [],
  resumeCompilation: null,
}

export function draftStorageKey(draft, account) {
  return `folio-draft:${account ? `google:${account}` : 'guest'}:${draft}`
}

export function hasLocalDraft(draft, account) {
  try { return localStorage.getItem(draftStorageKey(draft, account)) !== null }
  catch { return false }
}

export function selectDriveDraft(account, records, useLocalCache = true) {
  const candidates = ['existing', 'blank']
  const available = draft => Boolean(records[draft]) || (useLocalCache && hasLocalDraft(draft, account))
  try {
    const prior = localStorage.getItem(`folio-active-draft:${account}`) ?? localStorage.getItem('profile-studio-active-draft')
    if (candidates.includes(prior) && available(prior)) return prior
  } catch { /* Fall back to the available drafts. */ }
  return candidates.find(available) ?? 'blank'
}

export function isDriveDraft(value) {
  return value?.schema === 1 && typeof value.profile?.name === 'string' && Array.isArray(value.profile?.blocks)
    && value.profile.blocks.every(block => typeof block?.heading === 'string' && typeof block?.body === 'string' && Array.isArray(block?.fields))
}

export async function draftFingerprint(text) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('')
}

export async function saveDraftSyncAnchor(key, record, text, account) {
  const [hash, driveHash] = await Promise.all([draftFingerprint(text), draftFingerprint(JSON.stringify(record.data))])
  try { localStorage.setItem(key, JSON.stringify({ id: record.id, version: record.version, hash, driveHash, account })) }
  catch { /* Drive sync can continue without the browser marker. */ }
}

export function loadDraft(draft, account, remote) {
  let saved
  try {
    saved = JSON.parse(localStorage.getItem(draftStorageKey(draft, account)) || 'null')
    if (!saved && account && remote) {
      const anchor = JSON.parse(localStorage.getItem(`folio-sync-${draft}`) || 'null')
      if (anchor?.id === remote.id) {
        const key = draft === 'blank' ? 'profile-studio-blank-profile' : 'profile-studio-profile'
        saved = JSON.parse(localStorage.getItem(key) || 'null')
        if (saved) localStorage.setItem(draftStorageKey(draft, account), JSON.stringify(saved))
      }
    }
  } catch {
    // An unavailable browser store can still open the selected editor.
  }
  return loadProfile({ ...blankDefaults, ...saved })
}

export function preparePortfolio(profile) {
  const hasResume = profile.name.trim() && profile.blocks.some(block => block.heading.trim() || block.body.trim())
  if (!profile.resumeCompilation && !hasResume) return profile
  const resumeCompilation = compileResumeSections(profile.blocks, profile.resumeCompilation ?? {})
  return JSON.stringify(profile.resumeCompilation) === JSON.stringify(resumeCompilation)
    ? profile
    : { ...profile, resumeCompilation }
}
