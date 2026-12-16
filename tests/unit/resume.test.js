import assert from 'node:assert/strict'
import test from 'node:test'
import { compileResumeSections, resumeCollection } from '../../src/resumeModel.js'
import { inlineText, plainInlineText, renderBody, storeInlineRun } from '../../src/resumeText.js'

const section = (id, heading, level = 1, body = '') => ({ id, heading, level, body, fields: [] })

test('automatic matching supports alternate headings and preserves links after rename and reorder', () => {
  const project = section('project', 'Case studies')
  const projectEntry = section('case', 'New website', 2)
  const experience = section('experience-custom', 'wOrK')
  const job = section('role', 'Consultant', 2)
  const skills = section('tools', 'TECHNICAL SKILLS:')
  const input = [experience, job, project, projectEntry, skills]
  const matched = compileResumeSections(input)
  assert.deepEqual(matched, { summary: [], skills: ['tools'], experience: ['experience-custom'], projects: ['project'] })
  const changed = [skills, project, projectEntry, { ...experience, heading: 'Something custom' }, job]
  assert.deepEqual(compileResumeSections(changed, matched), matched)
  assert.deepEqual(resumeCollection(changed, 'experience', null, matched.experience), [job])
  assert.deepEqual(resumeCollection(changed, 'projects', null, matched.projects), [projectEntry])
  assert.deepEqual(compileResumeSections([skills], matched).experience, [])
})

test('resume emphasis and the four body formats preserve literal asterisks and escape HTML', () => {
  assert.equal(inlineText('*italic* **bold** ***both*** \\* <tag>'),
    '<em>italic</em> <strong>bold</strong> <strong><em>both</em></strong> &#42; &lt;tag&gt;')
  const phrase = '<tag> **literal** & "quoted"'
  const formatted = storeInlineRun(phrase, 7) + storeInlineRun('plain *text*', 0)
  assert.equal(inlineText(formatted), '<strong><em><u>&lt;tag&gt; **literal** &amp; &quot;quoted&quot;</u></em></strong>plain &#42;text&#42;')
  assert.equal(plainInlineText(formatted), phrase + 'plain *text*')
  assert.equal(plainInlineText(storeInlineRun('<span data-folio-emphasis="4">literal</span>', 0)),
    '<span data-folio-emphasis="4">literal</span>')
  assert.ok(!inlineText('<span data-folio-emphasis="7"><img src=x onerror=alert(1)></span>').includes('<img'))
  const sized = storeInlineRun('larger and struck', 8, 120)
  assert.equal(inlineText(sized), '<span data-folio-size="120" style="font-size:120%"><s>larger and struck</s></span>')
  assert.equal(plainInlineText(sized), 'larger and struck')
  assert.equal(inlineText(storeInlineRun('smaller', 0, 90)), '<span data-folio-size="90" style="font-size:90%">smaller</span>')
  assert.equal(inlineText(storeInlineRun('invalid', 0, '100%;color:red')), 'invalid')
  const body = 'First\nSecond'
  assert.equal(renderBody({ body, format: 'paragraph' }), '<p>First<br>Second</p>')
  assert.equal(renderBody({ body, format: 'round' }), '<ul><li>First</li><li>Second</li></ul>')
  assert.equal(renderBody({ body, format: 'dash' }), '<ul class="dash-list"><li>First</li><li>Second</li></ul>')
  assert.equal(renderBody({ body, format: 'numbered' }), '<ol><li>First</li><li>Second</li></ol>')
})
