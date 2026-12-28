import assert from 'node:assert/strict'
import test from 'node:test'
import { createServer } from 'vite'

test('current draft normalization and rendering use a shared resume structure, without a compatibility gate', async () => {
  const server = await createServer({
    configFile: false,
    optimizeDeps: { noDiscovery: true, include: [] },
    server: { middlewareMode: true, hmr: false, watch: null },
  })
  try {
    const { loadProfile, portfolioData, resumeDocument } = await server.ssrLoadModule('/src/templates.js')
    const { isDriveDraft } = await server.ssrLoadModule('/src/profileDrafts.js')
    const draft = {
      schema: 1,
      profile: {
        name: 'TEMPLATE_FIXTURE',
        blocks: [{ id: 'summary', heading: 'Summary', level: 1, fields: [], body: 'LINKED_FIXTURE', format: 'paragraph' }],
        portfolioHero: {
          introduction: { source: 'resume-summary', text: '' },
          headline: { source: 'manual', text: 'HIDDEN_FIXTURE', hidden: true },
        },
      },
    }
    const publicData = portfolioData(loadProfile(draft.profile))
    assert.equal(publicData.hero.introduction, 'LINKED_FIXTURE')
    assert.doesNotMatch(JSON.stringify(publicData), /HIDDEN_FIXTURE/)
    for (const resumeDesign of ['classic', 'modern', 'editorial']) {
      const profile = loadProfile({ ...draft.profile, resumeDesign, portfolioTemplate: 'data' })
      assert.equal(profile.resumeDesign, resumeDesign)
      assert.equal(profile.portfolioTemplate, 'data')
      assert.match(resumeDocument(profile), /LINKED_FIXTURE/)
      assert.deepEqual(portfolioData(profile), publicData)
    }
    assert.equal(loadProfile(draft.profile).portfolioTemplate, undefined)
    const unknown = { ...draft.profile, resumeDesign: 'unknown-design', portfolioTemplate: 'unknown-site' }
    assert.equal(isDriveDraft({ ...draft, profile: unknown }), true)
    const normalized = loadProfile(unknown)
    assert.equal(normalized.resumeDesign, 'classic')
    assert.equal(normalized.portfolioTemplate, 'unknown-site')
    assert.deepEqual(portfolioData(normalized), publicData)
    const copy = structuredClone(normalized)
    copy.blocks[0].body = 'COPY_FIXTURE'
    assert.equal(portfolioData(copy).hero.introduction, 'COPY_FIXTURE')
    assert.equal(portfolioData(normalized).hero.introduction, 'LINKED_FIXTURE')
  } finally {
    await server.close()
  }
})

// Executable examples of the proposed contract. These definitions are not loaded by Folio Studio.
const resumeFixtures = ['fixture-a', 'fixture-b', 'fixture-c']
const portfolioFixtures = [
  { id: 'fixture-grid', parent: 'fixture-a', map: resume => ({ intro: resume.summary }) },
  { id: 'fixture-list', parent: 'fixture-a', map: resume => ({ lead: resume.summary }) },
  { id: 'fixture-research', parent: 'fixture-b', map: resume => ({ citationCount: resume.publications.length }) },
]

function assertFixtureRegistry(resumes, portfolios) {
  for (const ids of [resumes, portfolios.map(({ id }) => id)]) {
    assert.equal(ids.length, new Set(ids).size, 'duplicate ID')
  }
  for (const { parent } of portfolios) {
    assert.ok(typeof parent === 'string' && resumes.includes(parent), 'one valid parent required')
  }
}

function fixtureSelection(document) {
  if (!resumeFixtures.includes(document.resumeId)) return 'unavailable resume'
  if (document.portfolioId === null) return 'resume only'
  const portfolio = portfolioFixtures.find(({ id }) => id === document.portfolioId)
  if (!portfolio) return 'unavailable portfolio'
  return portfolio.parent === document.resumeId ? 'compatible' : 'incompatible'
}

test('proposed contract fixtures allow zero, one or many children and reject invalid identities', () => {
  assertFixtureRegistry(resumeFixtures, portfolioFixtures)
  assert.deepEqual(resumeFixtures.map(id => portfolioFixtures.filter(site => site.parent === id).map(site => site.id)), [
    ['fixture-grid', 'fixture-list'], ['fixture-research'], [],
  ])
  for (const parent of [undefined, 'unregistered', ['fixture-a', 'fixture-b']]) {
    assert.throws(() => assertFixtureRegistry(resumeFixtures, [{ id: 'invalid-site', parent }]), /one valid parent/)
  }
  assert.throws(() => assertFixtureRegistry([...resumeFixtures, resumeFixtures[0]], portfolioFixtures), /duplicate ID/)
  assert.throws(() => assertFixtureRegistry(resumeFixtures, [...portfolioFixtures, portfolioFixtures[0]]), /duplicate ID/)
  for (const [resumeId, portfolioId, expected] of [
    ['fixture-a', 'fixture-grid', 'compatible'],
    ['fixture-b', 'fixture-research', 'compatible'],
    ['fixture-c', null, 'resume only'],
    ['fixture-c', 'fixture-grid', 'incompatible'],
    ['fixture-a', 'missing', 'unavailable portfolio'],
    ['missing', null, 'unavailable resume'],
  ]) {
    const document = Object.freeze({ resumeId, portfolioId })
    assert.equal(fixtureSelection(document), expected)
    assert.deepEqual(document, { resumeId, portfolioId })
  }
})

test('proposed mapping fixtures resolve within an independent document and allow different resume data', () => {
  const original = {
    id: 'document-one', name: 'Fixture name', resumeId: 'fixture-a', portfolioId: 'fixture-grid',
    resume: { summary: 'ORIGINAL' }, portfolio: { caption: { source: 'manual', text: 'PRIVATE_FIXTURE', hidden: true } },
  }
  const copy = { ...structuredClone(original), id: 'document-two' }
  copy.resume.summary = 'COPY'
  assert.equal(copy.name, original.name)
  assert.equal(fixtureSelection(copy), 'compatible')
  assert.deepEqual(copy.portfolio, original.portfolio)
  assert.deepEqual(portfolioFixtures[0].map(original.resume), { intro: 'ORIGINAL' })
  assert.deepEqual(portfolioFixtures[0].map(copy.resume), { intro: 'COPY' })
  const research = {
    id: 'document-three', resumeId: 'fixture-b', portfolioId: 'fixture-research',
    resume: { publications: [{ doi: 'fixture-identifier' }] },
  }
  assert.equal(fixtureSelection(research), 'compatible')
  assert.deepEqual(portfolioFixtures[2].map(research.resume), { citationCount: 1 })
})
