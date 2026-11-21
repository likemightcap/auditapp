import assert from 'node:assert/strict'
import test from 'node:test'
import { createServer } from 'vite'
import react from '@vitejs/plugin-react'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { IDBFactory } from 'fake-indexeddb'
import { enterDate, enterText, formatPhoneForDisplay, presetCode } from '../src/audit-shell/fields/fieldInput.ts'
import { jobInputPresets } from '../src/domain/options/inputPresets.ts'
import { applyEdits, fieldById, jobFields, sections, jobFieldPresentation } from '../src/audit-shell/job-info/fields.ts'
import { JobSession } from '../src/audit-shell/job-info/JobSession.ts'
import { buildNewJob, emptyNewJob } from '../src/audit-shell/jobs/jobDetails.ts'
import { IndexedDbAuditRepository } from '../src/repositories/IndexedDbAuditRepository.ts'
import { simulatedServiceTitanOwnership } from './helpers/fieldOwnership.fixture.ts'

const cell = (input) => ({ state: 'answered', input, reason: '' })
const blank = { state: 'unanswered', input: '', reason: '' }
const starter = () => buildNewJob({ ...emptyNewJob, customerName: 'Synthetic controls customer', addressLine1: '2 Test Street', auditDate: '2028-02-29' })
let server, AuditFieldInput, SubsectionNavigation
test.before(async () => {
  server = await createServer({
    configFile: false, plugins: [react()], cacheDir: 'node_modules/.cache/audit-field-control-tests',
    optimizeDeps: { noDiscovery: true, include: [] }, server: { middlewareMode: true, hmr: false, watch: null },
  })
  ;({ AuditFieldInput } = await server.ssrLoadModule('/src/audit-shell/fields/AuditFieldInput.tsx'))
  ;({ SubsectionNavigation } = await server.ssrLoadModule('/src/audit-shell/SubsectionNavigation.tsx'))
})
test.after(async () => { await server?.close() })
function renderField(id, value = blank, props = {}) {
  return renderToStaticMarkup(createElement(AuditFieldInput, {
    field: fieldById(id), cell: value, access: { editable: true, sourceLabel: null, caption: null },
    onChange() {}, onFocus() {}, onBlur() {}, onCustomMode() {}, ...props,
  }))
}

test('subsection navigation renders eight icon tabs with one active tabstop and shared arrows', () => {
  for (const [, selected] of sections.entries()) {
    const html = renderToStaticMarkup(createElement(SubsectionNavigation, { items: sections, selected: selected.id, panelId: 'test-panel', onSelect() {} }))
    assert.equal((html.match(/role="tab"/g) ?? []).length, 8)
    assert.equal((html.match(/aria-selected="true"/g) ?? []).length, 1)
    assert.equal((html.match(/tabindex="0"/g) ?? []).length, 1)
    assert.equal((html.match(/<svg/g) ?? []).length, 10)
    assert.match(html, /aria-controls="test-panel"/)
    assert.doesNotMatch(html, /<select/)
    assert.match(html, /aria-label="Previous subsection"/)
    assert.match(html, /aria-label="Next subsection"/)
  }
})

test('dates render native date inputs and store ISO date-only strings without conversion', () => {
  const job = starter()
  for (const id of ['/auditMetadata/auditDate', '/auditMetadata/resultsDate']) {
    const html = renderField(id, cell('2028-02-29'))
    assert.match(html, /type="date"/)
    assert.match(html, /value="2028-02-29"/)
    const result = applyEdits(job, { [id]: enterDate(blank, '2028-02-29', false) }, () => 'test-id')
    assert.deepEqual(result.errors, {})
    assert.equal(fieldById(id).get(result.job).value, '2028-02-29')
    assert.equal(fieldById(id).get(applyEdits(result.job, { [id]: enterDate(cell('2028-02-29'), '', false) }, () => 'test-id').job).state, 'unanswered')
  }
})

test('incomplete native date input cannot erase or persist over a prior date; correction clears draft error', () => {
  const job = starter()
  const incomplete = enterDate(cell('2028-02-29'), '', true)
  const result = applyEdits(job, { '/auditMetadata/auditDate': incomplete }, () => 'test-id')
  assert.match(result.errors['/auditMetadata/auditDate'], /complete calendar date/)
  assert.deepEqual(result.job.auditMetadata.auditDate, job.auditMetadata.auditDate)
  assert.equal(enterDate(incomplete, '2028-03-01', false).inputIssue, undefined)
  assert.equal(enterDate(incomplete, '', false).state, 'unanswered')
})

test('telephone hints and friendly formatting preserve international numbers and extensions as strings', () => {
  const html = renderField('phone-primary', cell('2015550123'))
  assert.match(html, /type="tel"/); assert.match(html, /inputMode="tel"/); assert.match(html, /autoComplete="tel"/)
  assert.match(html, /\(201\) 555-0123/)
  assert.equal(formatPhoneForDisplay('+1 2015550123 x42'), '+1 (201) 555-0123 ext. 42')
  assert.equal(formatPhoneForDisplay('+44 20 7946 0958'), '+44 20 7946 0958')
  assert.equal(formatPhoneForDisplay('555-0100 ext. 5'), '555-0100 ext. 5')
  assert.equal(formatPhoneForDisplay('office line pending'), 'office line pending')
  const raw = '12015550123 ext 42'
  const result = applyEdits(starter(), { 'phone-primary': cell(raw) }, () => 'test-contact')
  assert.equal(result.job.customer.contacts[0].value.value, raw)
  assert.match(renderField('email-primary'), /type="email"/)
  assert.match(renderField('email-primary'), /inputMode="email"/)
  assert.match(renderField('email-primary'), /autoComplete="email"/)
})

test('whole counts and decimal measurements get appropriate keyboard hints, without native number inputs', () => {
  for (const id of ['/household/occupants', '/household/bedrooms']) {
    assert.match(renderField(id, cell('8')), /inputMode="numeric"/)
  }
  for (const id of ['/household/yearsOwned', '/household/bathrooms']) {
    assert.match(renderField(id, cell('8.5')), /inputMode="decimal"/)
  }
  for (const field of jobFields.filter(({ kind }) => kind === 'number')) {
    assert.doesNotMatch(renderField(field.id, cell('9')), /type="number"/)
  }
})

test('approved numeric presets are exact shortcuts, with no defaults or changed canonical enumeration', () => {
  assert.deepEqual(jobInputPresets.occupants.map(({ code }) => code), ['1', '2', '3', '4', '5', '6'])
  assert.deepEqual(jobInputPresets.bedrooms.map(({ code }) => code), ['0', '1', '2', '3', '4', '5', '6'])
  assert.deepEqual(jobInputPresets.bathrooms.map(({ code }) => code), ['1', '1.5', '2', '2.5', '3', '3.5', '4'])
  for (const [key, presets] of Object.entries(jobInputPresets)) {
    const id = `/household/${key}`
    assert.match(renderField(id), /value="unanswered" selected/)
    assert.doesNotMatch(renderField(id), /id="[^"]+-exact"/)
    for (const preset of presets) {
      const result = applyEdits(starter(), { [id]: cell(preset.code) }, () => 'test-id')
      assert.deepEqual(result.errors, {})
      assert.equal(fieldById(id).get(result.job).value, Number(preset.code))
      assert.equal(presetCode(cell(preset.code), presets), preset.code)
    }
  }
  assert.equal(presetCode(cell('2.0'), jobInputPresets.bathrooms), '2')
  assert.equal(presetCode(cell(''), jobInputPresets.bedrooms), undefined)
  assert.equal(presetCode(cell('0x1'), jobInputPresets.bedrooms), undefined)
  assert.equal(presetCode(cell('2e0'), jobInputPresets.bathrooms), undefined)
})

test('custom values, zero outside presets and invalid intermediate input reveal exact entry without coercion', () => {
  for (const raw of ['0', '9', '.']) {
    const html = renderField('/household/occupants', cell(raw))
    assert.match(html, /value="custom" selected/)
    assert.match(html, /aria-label="Number of occupants: exact value"/)
    assert.ok(html.includes(`value="${raw}"`))
  }
  assert.match(renderField('/household/bathrooms', blank, { customMode: true }), /id="[^"]+-exact"/)
  assert.equal(enterText(cell('5'), '').state, 'unanswered')
  assert.ok(applyEdits(starter(), { '/household/occupants': cell('.') }, () => 'test-id').errors['/household/occupants'])
  assert.ok(applyEdits(starter(), { '/household/bathrooms': cell('1.25') }, () => 'test-id').errors['/household/bathrooms'])
})

test('HOA and bill availability use segmented choices while long catalogs remain selects', () => {
  for (const id of ['/household/hoa', '/billAccess/availability']) {
    const html = renderField(id, { state: 'unknown', input: '', reason: '' })
    assert.match(html, /class="audit-segmented-choice"/)
    assert.match(html, /aria-pressed="true" data-value="unknown"/)
  }
  for (const id of ['/auditMetadata/jobType', '/auditMetadata/stage', '/program/code', '/billAccess/retrievalMethod']) {
    assert.match(renderField(id), /<select/)
    assert.doesNotMatch(renderField(id), /class="audit-segmented-choice"/)
  }
  assert.doesNotMatch(renderField('/billAccess/retrievalMethod'), /<button/)
  assert.match(renderField('/household/yearsOwned'), /<button[^>]*aria-pressed="false"/)
})

test('managed date, phone, preset and segmented fields expose no editable picker or preset override', () => {
  const job = starter()
  const ownership = simulatedServiceTitanOwnership(job)
  const access = jobFieldPresentation(job, fieldById('/auditMetadata/auditDate'), ownership)
  for (const id of ['/auditMetadata/auditDate', 'phone-primary', '/household/bedrooms', '/household/hoa', '/household/yearsOwned', '/billAccess/retrievalMethod']) {
    const html = renderField(id, cell('2'), { access })
    assert.match(html, /readOnly/)
    assert.doesNotMatch(html, /type="date"|<select|<button|Other \/ Exact/)
  }
})

test('custom-entry UI state and values survive section changes but never create duplicate stored fields', async (t) => {
  const repository = new IndexedDbAuditRepository({ indexedDB: new IDBFactory(), databaseName: 'audit-app-audit-records-test-final-controls' })
  const job = await repository.create(starter())
  const session = new JobSession(job.id, repository, () => {})
  t.after(() => { session.pause(); repository.close() })
  await session.load()
  session.setCustomEntry('/household/bathrooms', true)
  assert.equal(session.getSnapshot().dirty.length, 0, 'Choosing exact mode fabricated an answer')
  session.edit('/household/bathrooms', cell('4.5'))
  session.selectSection('customer')
  await session.save()
  session.selectSection('household')
  assert.ok(session.getSnapshot().customFields.includes('/household/bathrooms'))
  assert.equal(session.cell('/household/bathrooms').input, '4.5')
  session.setCustomEntry('/household/bathrooms', false)
  session.edit('/household/bathrooms', cell('2'))
  await session.save()
  assert.equal(session.cell('/household/bathrooms').input, '2')
  session.setCustomEntry('/household/bathrooms', true)
  assert.equal(session.cell('/household/bathrooms').input, '2', 'Hidden custom value overrode the selected preset')
  session.edit('/household/bathrooms', enterText(cell('2'), ''))
  await session.save()
  const saved = await repository.get(job.id)
  assert.equal(saved.household.bathrooms.state, 'unanswered')
  assert.deepEqual(Object.keys(saved), Object.keys(job))
  assert.equal(saved.schemaVersion, starter().schemaVersion)
  const reopened = new JobSession(job.id, repository, () => {})
  t.after(() => reopened.pause())
  await reopened.load()
  assert.equal(reopened.cell('/household/bathrooms').state, 'unanswered')
})
