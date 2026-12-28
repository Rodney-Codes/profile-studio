import assert from 'node:assert/strict'
import test from 'node:test'
import { changePortfolioFieldMode, resolvePortfolioField } from '../../src/portfolioFieldMode.js'
import { storeInlineRun } from '../../src/resumeText.js'

test('formatted linked content seeds Custom and compares by rendered formatting', () => {
  const formatted = storeInlineRun('Fixture', 1)
  const linked = () => formatted
  const unexpectedWarning = () => assert.fail('Equivalent formatting does not need confirmation')
  assert.deepEqual(changePortfolioFieldMode({ source: 'resume', text: '' }, 'manual', linked, true, unexpectedWarning),
    { source: 'manual', text: formatted })
  assert.deepEqual(changePortfolioFieldMode({ source: 'manual', text: '**Fixture**' }, 'resume', linked, true, unexpectedWarning),
    { source: 'resume', text: '' })
})

test('meaningful Custom warns before linking to an empty source, while Hidden does not', () => {
  const custom = { source: 'manual', text: 'RETAINED_CUSTOM' }
  const linked = () => ''
  let warnings = 0
  const cancel = () => { warnings += 1; return false }
  assert.equal(changePortfolioFieldMode(custom, 'resume', linked, false, cancel), custom)
  assert.equal(warnings, 1)
  const hidden = changePortfolioFieldMode(custom, 'hidden', linked, false, cancel)
  assert.equal(resolvePortfolioField(hidden, linked), '')
  assert.deepEqual(changePortfolioFieldMode(hidden, 'manual', linked, false, cancel), custom)
  assert.deepEqual(changePortfolioFieldMode(hidden, 'resume', linked, false, cancel), { source: 'resume', text: '' })
  assert.equal(warnings, 1)
})
