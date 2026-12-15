import assert from 'node:assert/strict'
import test from 'node:test'
import { compileResumeSections, resumeCollection } from '../../src/resumeModel.js'
import { inlineText, renderBody } from '../../src/resumeText.js'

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
  const body = 'First\nSecond'
  assert.equal(renderBody({ body, format: 'paragraph' }), '<p>First<br>Second</p>')
  assert.equal(renderBody({ body, format: 'round' }), '<ul><li>First</li><li>Second</li></ul>')
  assert.equal(renderBody({ body, format: 'dash' }), '<ul class="dash-list"><li>First</li><li>Second</li></ul>')
  assert.equal(renderBody({ body, format: 'numbered' }), '<ol><li>First</li><li>Second</li></ol>')
})
