import assert from 'node:assert/strict'
import test from 'node:test'
import { IDBFactory } from 'fake-indexeddb'
import { createServer } from 'vite'
import react from '@vitejs/plugin-react'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { buildNewJob, emptyNewJob } from '../src/audit-shell/jobs/jobDetails.ts'
import { enterText, chooseObservation } from '../src/audit-shell/fields/fieldInput.ts'
import { applyEdits, cellFrom, fieldById, jobFieldKey, jobFieldPresentation } from '../src/audit-shell/job-info/fields.ts'
import { parseAuditJob } from '../src/domain/audit/model.ts'
import { answered } from '../src/domain/audit/fields.ts'
import { parseFieldOwnership, presentField } from '../src/domain/audit/fieldOwnership.ts'
import { simulatedServiceTitanOwnership } from './helpers/fieldOwnership.fixture.ts'
import { JobSession } from '../src/audit-shell/job-info/JobSession.ts'
import { IndexedDbAuditRepository } from '../src/repositories/IndexedDbAuditRepository.ts'

const starter = () => buildNewJob({ ...emptyNewJob, customerName: 'Synthetic owner', addressLine1: '1 Synthetic Street' })
const cell = (input) => ({ state: 'answered', input, reason: '' })
const id = (slot) => `test-only-${slot}`
let server, AuditFieldInput, JobInformation
test.before(async () => {
  server = await createServer({
    configFile: false, plugins: [react()], cacheDir: 'node_modules/.cache/audit-field-refinement-tests',
    optimizeDeps: { noDiscovery: true, include: [] }, server: { middlewareMode: true, hmr: false, watch: null },
  })
  ;({ AuditFieldInput } = await server.ssrLoadModule('/src/audit-shell/fields/AuditFieldInput.tsx'))
  ;({ JobInformation } = await server.ssrLoadModule('/src/audit-shell/job-info/JobInformation.tsx'))
})
test.after(async () => { await server?.close() })
const render = (field, value, access = { editable: true, sourceLabel: null, caption: null }) =>
  renderToStaticMarkup(createElement(AuditFieldInput, {
    field, cell: value, access, onChange() {}, onFocus() {}, onBlur() {},
  }))

test('ordinary text has one editable input and no field-state selector', () => {
  for (const key of ['owner-0', 'owner-1', 'additional-contact', 'phone-primary', 'email-primary',
    '/property/addressLine1', '/property/city', '/property/state', '/property/postalCode', '/auditMetadata/auditor']) {
    const html = render(fieldById(key), { state: 'unanswered', input: '', reason: '' })
    assert.equal((html.match(/<input/g) ?? []).length, 1, key)
    assert.doesNotMatch(html, /<select|<details|readOnly|disabled|Value entered/)
  }
})

test('typing, clearing and zero update canonical states without a selector', () => {
  const original = { state: 'unanswered', input: '', reason: '' }
  assert.deepEqual(enterText(original, 'Value'), cell('Value'))
  assert.deepEqual(enterText(cell('Value'), ''), original)
  assert.equal(enterText(cell('Value'), '  ').state, 'unanswered')
  const result = applyEdits(starter(), {
    '/household/occupants': enterText(original, '0'), '/household/hoa': cell('false'),
    '/property/city': enterText(cell('Old'), ''),
  }, id)
  assert.deepEqual(result.errors, {})
  assert.equal(result.job.household.occupants.value, 0)
  assert.equal(result.job.household.hoa.value, false)
  assert.equal(result.job.property.city.state, 'unanswered')
})

test('stored special observations retain state and reason until deliberately replaced', () => {
  for (const state of ['unknown', 'not_observed', 'not_applicable']) {
    const observation = { state, input: '', reason: 'Historical explanation' }
    assert.deepEqual(enterText(observation, ''), observation)
    assert.equal(enterText(observation, '  ').state, state)
    assert.deepEqual(enterText(observation, 'New observation'), cell('New observation'))
    assert.deepEqual(chooseObservation(observation, 'unanswered'), { state: 'unanswered', input: '', reason: '' })
    const html = render(fieldById('owner-0'), observation)
    assert.match(html, /Historical explanation/)
    assert.match(html, /Observation details/)
    assert.doesNotMatch(html, /<details[^>]* open|<input[^>]*disabled/)
    assert.equal((html.match(/<select/g) ?? []).length, 1)
  }
})

test('household/bills use inline Unknown controls instead of expanded observation menus', () => {
  const html = render(fieldById('/household/bedrooms'), cell('0'))
  assert.match(html, /<option value="unknown">Unknown<\/option>/)
  assert.doesNotMatch(html, /Observation options|<details class="audit-observation-options">/)
  const bills = render(fieldById('/billAccess/availability'), { state: 'unknown', input: '', reason: 'Awaiting customer' })
  assert.match(bills, /aria-pressed="true" data-value="unknown"/)
  assert.doesNotMatch(bills, /Observation options|<details class="audit-observation-options">/)
})

test('source presentation covers provider, map, calculation and unverified imports without guessing authority', () => {
  const job = starter()
  const context = simulatedServiceTitanOwnership(job)
  for (const source of ['servicetitan', 'snuggpro', 'companycam', 'map_geometry', 'calculated']) {
    const metadata = { ...context.fields[0], source }
    const access = presentField(answered('Synthetic value'), metadata, true)
    assert.equal(access.editable, false)
    assert.match(access.caption, /Test simulation/)
    const html = render(fieldById('owner-0'), cell('<Synthetic value>'), access)
    assert.match(html, /readOnly/); assert.match(html, /audit-managed-value/)
    assert.doesNotMatch(html, /disabled|<select|Observation options/)
    assert.match(html, /&lt;Synthetic value&gt;/)
    assert.ok(html.includes(access.sourceLabel))
  }
  const imported = presentField(answered('Existing import', { source: 'imported', recordedAt: job.createdAt, reference: 'legacy import' }))
  assert.equal(imported.editable, true)
  assert.equal(imported.sourceLabel, 'Imported (provider unverified)')
  job.integrations.servicetitan.jobId = 'test-only-unverified-id'
  assert.equal(jobFieldPresentation(job, fieldById('owner-0'), null).editable, true)
})

test('scoped ownership validation rejects wrong job/revision, duplicate keys and unverifiable external metadata', () => {
  const job = starter()
  const context = simulatedServiceTitanOwnership(job)
  assert.deepEqual(parseFieldOwnership(context, job), context)
  assert.throws(() => parseFieldOwnership({ ...context, jobId: 'another-test-job' }, job), /does not match/)
  assert.throws(() => parseFieldOwnership({ ...context, revision: 100 }, job), /does not match/)
  assert.throws(() => parseFieldOwnership({ ...context, fields: [context.fields[0], context.fields[0]] }, job), /Duplicate/)
  assert.throws(() => parseFieldOwnership({ ...context, mode: 'verified' }, job), /scoped record reference/)
  assert.throws(() => parseFieldOwnership({ ...context, fields: [{ ...context.fields[0], syncStatus: 'synced' }] }, job), /synchronization time/)
  assert.throws(() => parseFieldOwnership({ ...context, fields: [{ ...context.fields[0], source: 'unsupported' }] }, job), /option code/)
})

test('stale, disconnected, missing and conflicted authoritative values remain locked with truthful status', () => {
  const metadata = simulatedServiceTitanOwnership(starter()).fields[0]
  for (const [syncStatus, label] of [['stale', 'stale'], ['unavailable', 'unavailable'], ['disconnected', 'Disconnected'],
    ['missing', 'missing'], ['conflict', 'conflict'], ['not_connected', 'Not connected']]) {
    const access = presentField({ state: 'unanswered' }, { ...metadata, syncStatus })
    assert.equal(access.editable, false)
    assert.ok(access.caption.includes(label))
    assert.doesNotMatch(access.caption, /Synchronized/)
    assert.match(render(fieldById('owner-0'), { state: 'unanswered', input: '', reason: '' }, access), /Not entered/)
  }
  assert.equal(presentField(answered('x'), { ...metadata, authoritative: false, editability: 'editable' }).editable, true)
  assert.equal(presentField(answered('x'), { ...metadata, authoritative: false, editability: 'editable', syncStatus: 'conflict' }).editable, false)
})

test('ownership keys use stable entity IDs, not array indices or display labels', () => {
  const job = starter()
  job.customer.owners.push({ id: 'test-owner/second?#', name: answered('Second') })
  const key = jobFieldKey(job, fieldById('owner-1'))
  assert.equal(key, '/customer/owners/test-owner%2Fsecond%3F%23/name')
  job.customer.owners.reverse()
  assert.equal(jobFieldKey(job, fieldById('owner-0')), key)
})

async function setup(t, resolver = () => null) {
  const repository = new IndexedDbAuditRepository({ indexedDB: new IDBFactory(), databaseName: 'audit-app-audit-records-test-field-refinement' })
  const job = await repository.create(starter())
  const session = new JobSession(job.id, repository, () => {}, () => {}, resolver)
  t.after(() => { session.pause(); repository.close() })
  await session.load()
  return { repository, session, job }
}

test('simulated managed sections have grouped source captions; local fields remain editable', async (t) => {
  const { session } = await setup(t, simulatedServiceTitanOwnership)
  const html = renderToStaticMarkup(createElement(JobInformation, { session, snapshot: session.getSnapshot() }))
  assert.match(html, /aria-label="Field sources"/)
  assert.match(html, /Test simulation - no live synchronization/)
  assert.equal((html.match(/class="audit-source-summary"/g) ?? []).length, 1)
  assert.match(html, /readOnly/)
  assert.match(html, /id="job-field-phone-primary"/)
  assert.doesNotMatch(html, /Value entered|Admin Settings|Connect ServiceTitan/)
})

test('managed writes are rejected by the session and sparse patch while unrelated observations save', async (t) => {
  const { repository, session, job } = await setup(t, simulatedServiceTitanOwnership)
  session.edit('owner-0', cell('Forbidden overwrite'))
  assert.match(session.getSnapshot().errors['owner-0'], /read-only/)
  assert.equal(session.getSnapshot().dirty.length, 0)
  const changes = { 'owner-0': cell('Forbidden'), '/notes/general': cell('Allowed note') }
  const candidate = applyEdits(job, changes, id, simulatedServiceTitanOwnership(job))
  assert.match(candidate.errors['owner-0'], /read-only/)
  assert.deepEqual(candidate.job.customer, job.customer)
  session.edit('/notes/general', cell('Allowed note'))
  await session.save()
  const saved = await repository.get(job.id)
  assert.deepEqual(saved.customer, job.customer)
  assert.equal(saved.notes.general.value, 'Allowed note')
  assert.deepEqual(saved.integrations, job.integrations)
  assert.equal(session.getSnapshot().ownership.revision, saved.revision)
  assert.equal(session.getSnapshot().ownership.fields[0].lastSyncedAt, null)
})

test('ownership arriving during conflict recovery cannot overwrite the newly managed value', async (t) => {
  let managed = false
  const { repository, session, job } = await setup(t, (base) => managed ? simulatedServiceTitanOwnership(base) : null)
  session.edit('owner-0', cell('Pending manual owner'))
  await repository.save(applyEdits(job, { 'owner-0': cell('External synthetic owner'), '/notes/mechanical': cell('Retain note') }, id).job)
  managed = true
  await session.save()
  assert.ok(session.getSnapshot().errors['owner-0'])
  await session.load()
  assert.equal(session.getSnapshot().error.code, 'conflict')
  await session.reviewLatest()
  await session.applyReviewed()
  assert.match(session.getSnapshot().errors['owner-0'], /read-only/)
  assert.equal(session.cell('owner-0').input, 'Pending manual owner')
  const saved = await repository.get(job.id)
  assert.equal(saved.customer.owners[0].name.value, 'External synthetic owner')
  assert.equal(saved.notes.mechanical.value, 'Retain note')
  const html = renderToStaticMarkup(createElement(JobInformation, { session, snapshot: session.getSnapshot() }))
  assert.match(html, /Unsaved local draft/)
  assert.match(html, /External synthetic owner<\/textarea>/)
  assert.doesNotMatch(html, /Pending manual owner<\/textarea>/)
  session.acceptManagedValue('owner-0')
  assert.equal(session.getSnapshot().dirty.length, 0)
  assert.equal(session.cell('owner-0').input, 'External synthetic owner')
  assert.deepEqual(await repository.get(job.id), saved)
})

test('existing schema-v1 records load and round trip without migration, guessed ownership or field loss', async (t) => {
  const { repository, job } = await setup(t)
  job.customer.owners[0].name = { state: 'not_observed', reason: 'Legacy observation' }
  job.property.city = { state: 'unknown', reason: 'Legacy reason' }
  job.building.yearBuilt = answered(1950, { source: 'imported', recordedAt: job.createdAt, reference: 'Existing import' })
  const old = await repository.save(job)
  const before = JSON.stringify(old)
  const loaded = await repository.get(job.id)
  assert.equal(JSON.stringify(loaded), before)
  assert.equal(loaded.schemaVersion, 1)
  assert.deepEqual(parseAuditJob(loaded), old)
  const session = new JobSession(job.id, repository, () => {})
  t.after(() => session.pause())
  await session.load()
  session.edit('/notes/general', enterText({ state: 'unanswered', input: '', reason: '' }, 'Refined editor note'))
  await session.save()
  const after = await repository.get(job.id)
  for (const section of ['customer', 'property', 'building', 'integrations', 'review', 'layoutReference']) assert.deepEqual(after[section], old[section])
  assert.deepEqual(Object.keys(after), Object.keys(old))
  assert.equal(session.getSnapshot().ownership, null)
  assert.deepEqual(cellFrom(after.customer.owners[0].name), { state: 'not_observed', input: '', reason: 'Legacy observation' })
})
