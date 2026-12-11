import assert from 'node:assert/strict'
import test from 'node:test'
import { IDBFactory, IDBObjectStore } from 'fake-indexeddb'
import { buildNewJob, emptyNewJob } from '../src/audit-shell/jobs/jobDetails.ts'
import { applyEdits, cellFrom, contactFor, fieldById, jobFields, sections } from '../src/audit-shell/job-info/fields.ts'
import { JobSession } from '../src/audit-shell/job-info/JobSession.ts'
import { IndexedDbAuditRepository } from '../src/repositories/IndexedDbAuditRepository.ts'
import { answered } from '../src/domain/audit/fields.ts'
import { electricUtilities, gasUtilities, programs } from '../src/domain/options/catalogs.ts'
import { decodeAuditRecord } from '../src/repositories/auditMigrations.ts'

const starter = () => buildNewJob({
  ...emptyNewJob, customerName: 'Original owner', addressLine1: '10 Example Street', auditDate: '2028-02-29',
})
const cell = (input) => ({ state: 'answered', input, reason: '' })
const ids = (slot) => `stable-${slot}`
async function setup(t) {
  const factory = new IDBFactory()
  const options = { indexedDB: factory, databaseName: 'audit-app-audit-records-test-job-information' }
  const repository = new IndexedDbAuditRepository(options)
  const job = await repository.create(starter())
  let saves = 0
  const session = new JobSession(job.id, repository, () => { saves++ })
  t.after(() => { session.pause(); repository.close() })
  await session.load()
  return { repository, session, job, options, saves: () => saves }
}

test('Job editor reads the New Job owner, property and date without copying them', () => {
  const job = starter()
  for (const [id, value] of [['owner-0', 'Original owner'], ['/property/addressLine1', '10 Example Street'], ['/auditMetadata/auditDate', '2028-02-29']]) {
    assert.equal(cellFrom(fieldById(id).get(job)).input, value)
  }
  assert.equal(new Set(jobFields.map(({ id }) => id)).size, jobFields.length)
})

test('customer information exposes exactly six visible fields in the requested order', () => {
  const customer = jobFields.filter((field) => field.section === 'customer')
  assert.deepEqual(customer.map((field) => field.id), [
    'owner-0', 'owner-1', 'phone-primary', 'phone-alternate', 'email-primary', 'email-alternate',
  ])
  assert.deepEqual(customer.map((field) => field.label), [
    'Homeowner', 'Secondary Homeowner', 'Primary Phone', 'Secondary Phone', 'Primary Email', 'Secondary Email',
  ])
})

test('every configured editor field maps to a canonical field with manual provenance', () => {
  for (const field of jobFields) {
    const input = field.kind === 'number' ? '2' : field.kind === 'boolean' ? 'false' : field.kind === 'date' ? '2028-02-29' :
      field.kind === 'email' ? 'owner@example.test' : field.kind === 'option' ? field.options[0].code :
        field.kind === 'chips' ? field.options.map(({ code }) => code) : 'Entered text'
    const base = starter()
    const before = structuredClone(base)
    const result = applyEdits(base, { [field.id]: cell(input) }, ids)
    assert.deepEqual(result.errors, {}, field.id)
    assert.deepEqual(base, before, 'Adapter mutated original record')
    assert.deepEqual(field.get(result.job), {
      state: 'answered', value: field.kind === 'number' ? 2 : field.kind === 'boolean' ? false : input,
      provenance: { source: 'manual', recordedAt: field.get(result.job).provenance.recordedAt, reference: null },
    })
    assert.deepEqual(result.job.integrations, base.integrations)
    assert.deepEqual(result.job.building, base.building)
    assert.deepEqual(result.job.layoutReference, base.layoutReference)
  }
})

test('all explicit observation states, reasons, zero, false and no concerns round trip', () => {
  for (const state of ['unanswered', 'unknown', 'not_observed', 'not_applicable']) {
    const { job, errors } = applyEdits(starter(), {
      '/household/occupants': { state, input: '', reason: 'Not disclosed' },
      '/billAccess/availability': { state, input: '', reason: 'Not disclosed' },
    }, ids)
    assert.deepEqual(errors, {})
    for (const field of [job.household.occupants, job.billAccess.availability]) {
      assert.deepEqual(field, state === 'unanswered' ? { state } : { state, reason: 'Not disclosed' })
    }
  }
  const { job, errors } = applyEdits(starter(), {
    '/household/occupants': cell('0'), '/household/hoa': cell('false'), '/concerns': cell([]),
  }, ids)
  assert.deepEqual(errors, {})
  assert.equal(job.household.occupants.value, 0)
  assert.equal(job.household.hoa.value, false)
  assert.deepEqual(job.concerns.value, [])
})

test('contact edits preserve stable entities, hidden additional contacts, extra owners and provenance', () => {
  const job = starter()
  job.customer.owners.push({ id: 'owner-two', name: answered('Owner Two') }, { id: 'owner-three', name: answered('Owner Three') })
  const hiddenAdditional = {
    id: 'legacy-additional', kind: { state: 'unanswered' }, primary: answered(false), value: { state: 'unanswered' }, name: answered('Legacy contact'),
  }
  const contact = { id: 'unclassified', kind: answered('phone'), primary: { state: 'unknown', reason: 'Imported' }, value: answered('555-0100'), name: answered('Other contact') }
  job.customer.contacts.push(contact, hiddenAdditional)
  job.customer.billToName = { state: 'not_observed', reason: 'Billing party unverified' }
  const changes = { 'owner-1': cell('Updated owner'), 'phone-primary': cell('555-0199') }
  const result = applyEdits(job, changes, ids).job
  assert.equal(result.customer.owners[1].id, 'owner-two')
  assert.deepEqual(result.customer.owners[2], job.customer.owners[2])
  assert.deepEqual(result.customer.contacts[0], contact)
  assert.deepEqual(result.customer.contacts[1], hiddenAdditional)
  assert.deepEqual(result.customer.billToName, job.customer.billToName)
  const repeated = applyEdits(result, changes, ids).job
  assert.equal(repeated.customer.contacts.length, result.customer.contacts.length)
  assert.equal(repeated.customer.owners.length, result.customer.owners.length)
})

test('gas and electric utility providers use separate approved local defaults, not Funding Program', () => {
  const gasField = fieldById('/billAccess/gasUtility')
  const electricField = fieldById('/billAccess/electricUtility')
  assert.equal(gasField.options, gasUtilities)
  assert.equal(electricField.options, electricUtilities)
  assert.deepEqual(gasUtilities.map(item => item.label), ['Elizabethtown Gas (ETG)', 'New Jersey Natural Gas (NJNG)', 'PSE&G',
    'South Jersey Gas (SJG)', 'Heating Oil Company', 'Propane Supplier', 'Other / Exact'])
  assert.deepEqual(electricUtilities.map(item => item.label), ['Atlantic City Electric (ACE)', 'Borough of Lavallette Electric',
    'Borough Of Milltown Electric', 'Borough Of Park Ridge Electric Department', 'Borough Of South River Electric Utility',
    'Butler Power and Light', 'Jersey Central Power & Light (JCP&L)', 'Madison Water and Electric Department',
    'Pemberton Borough Lighting', 'PSE&G', 'Rockland Electric', 'Seaside Heights Electric Utility',
    'Sussex Rural Electric Cooperative', 'Vineland Municipal Electric Utility', 'Other / Exact'])
  assert.deepEqual(programs.map(item => item.code), ['pseg', 'njng', 'ace', 'sjg', 'jcpl', 'other', 'private'])
  const edited = applyEdits(starter(), {
    '/billAccess/gasUtility': cell('njng'),
    '/billAccess/electricUtility': cell('jcpl'),
  }, ids).job
  assert.equal(edited.billAccess.gasUtility.value, 'njng')
  assert.equal(edited.billAccess.electricUtility.value, 'jcpl')
})

test('v9 utility values and provenance survive migration; Other / Exact saves independently', async t => {
  const old = starter()
  old.schemaVersion = 9
  old.billAccess.gasUtility = answered('private')
  old.billAccess.electricUtility = answered('njng')
  delete old.billAccess.gasUtilityOther
  delete old.billAccess.electricUtilityOther
  const migrated = decodeAuditRecord(old)
  assert.deepEqual(migrated.billAccess.gasUtility, old.billAccess.gasUtility)
  assert.deepEqual(migrated.billAccess.electricUtility, old.billAccess.electricUtility)
  assert.deepEqual(migrated.billAccess.gasUtilityOther, { state: 'unanswered' })
  assert.ok(!Object.hasOwn(old.billAccess, 'gasUtilityOther'))
  const { repository, options } = await setup(t)
  await repository.create(migrated)
  const session = new JobSession(migrated.id, repository, () => {})
  t.after(() => session.pause())
  await session.load()
  session.edit('/billAccess/gasUtility', cell('other'))
  session.edit('/billAccess/gasUtilityOther', cell('Sample independent provider'))
  await session.save()
  const reopened = new IndexedDbAuditRepository(options)
  t.after(() => reopened.close())
  const saved = await reopened.get(migrated.id)
  assert.equal(saved.billAccess.gasUtility.value, 'other')
  assert.equal(saved.billAccess.gasUtilityOther.value, 'Sample independent provider')
  assert.deepEqual(saved.billAccess.electricUtility, old.billAccess.electricUtility)
  assert.deepEqual(saved.program, old.program)
})

test('the Program subsection is gone from the audit while saved program data is retained', () => {
  assert.ok(!sections.some(section => section.id === 'program'))
  assert.throws(() => fieldById('/program/code'), /Unknown audit field/)
  const job = starter()
  job.program.code = answered('pseg')
  const edited = applyEdits(job, { '/auditMetadata/auditor': cell('A. Auditor') }, ids).job
  assert.deepEqual(edited.program, job.program)
})

test('audit details keep date and auditor, rename the stage, and drop results date and job type', () => {
  const audit = jobFields.filter(field => field.section === 'audit').map(field => [field.id, field.label])
  assert.deepEqual(audit, [['/auditMetadata/auditor', 'Auditor'], ['/auditMetadata/auditDate', 'Audit date'],
    ['/auditMetadata/stage', 'Job stage']])
  assert.deepEqual(Object.keys(starter().auditMetadata).sort(), ['auditDate', 'auditor', 'jobTemplate', 'stage'])
})

test('applicable Job validation rejects malformed dates, email, negative and invalid increments only', () => {
  for (const [id, invalid] of [
    ['/household/occupants', '-1'], ['/household/occupants', '1.5'], ['/household/bedrooms', '2.2'],
    ['/household/bathrooms', '1.25'], ['/household/yearsOwned', 'Infinity'], ['/household/yearsOwned', '0x10'],
    ['/auditMetadata/auditDate', '2026-02-29'], ['email-primary', 'missing-at'], ['/household/hoa', 'maybe'],
  ]) {
    assert.ok(applyEdits(starter(), { [id]: cell(invalid) }, ids).errors[id], `${id}: ${invalid}`)
  }
  for (const [id, valid] of [['/household/bathrooms', '1.5'], ['/household/yearsOwned', '0.5'], ['email-primary', 'a+b@example.test'], ['phone-primary', '+1 (555) 010-0000 ext 12']]) {
    assert.deepEqual(applyEdits(starter(), { [id]: cell(valid) }, ids).errors, {})
  }
  const job = starter()
  job.building.yearBuilt = answered(-1)
  assert.deepEqual(applyEdits(job, { '/property/city': cell('Updated') }, ids).errors, {}, 'Unrelated module blocked Job editing')
  job.household.bedrooms = answered(-1)
  assert.ok(applyEdits(job, { '/property/city': cell('Updated') }, ids).errors['/household/bedrooms'], 'Applicable Job validation was skipped')
})

test('save updates the same record and survives repository reload and Recent Jobs listing', async (t) => {
  const { repository, session, job, options, saves } = await setup(t)
  session.edit('owner-0', cell('Updated owner'))
  session.edit('/property/addressLine1', cell('20 Updated Street'))
  await session.save()
  assert.equal(saves(), 1)
  assert.equal(session.getSnapshot().base.id, job.id)
  assert.equal(session.getSnapshot().base.revision, job.revision + 1)
  assert.equal(session.getSnapshot().saved, true)
  assert.equal((await repository.list())[0].customer.owners[0].name.value, 'Updated owner')
  const reopened = new IndexedDbAuditRepository(options)
  t.after(() => reopened.close())
  assert.equal((await reopened.get(job.id)).property.addressLine1.value, '20 Updated Street')
})

test('active text is excluded from other saves; input stays unchanged until blur', async (t) => {
  const { repository, session, job } = await setup(t)
  session.focus('owner-0')
  session.edit('owner-0', cell(' Typing owner '))
  session.edit('/household/hoa', cell('false'))
  await session.save()
  assert.equal((await repository.get(job.id)).customer.owners[0].name.value, 'Original owner')
  assert.equal(session.cell('owner-0').input, ' Typing owner ')
  assert.deepEqual(session.getSnapshot().dirty, ['owner-0'])
  session.blur('owner-0')
  await session.save()
  assert.equal(session.cell('owner-0').input, ' Typing owner ')
  assert.equal((await repository.get(job.id)).customer.owners[0].name.value, 'Typing owner')
})

test('serialized saves never acknowledge or replace newer keystrokes', async (t) => {
  const { repository, session, job } = await setup(t)
  const original = repository.save.bind(repository)
  let release
  let calls = 0
  t.mock.method(repository, 'save', async (candidate) => {
    calls++
    if (calls === 1) await new Promise((resolve) => { release = resolve })
    return original(candidate)
  })
  session.edit('owner-0', cell('First edit'))
  const saving = session.save()
  assert.equal(session.getSnapshot().saving, true)
  session.edit('owner-0', cell('Newer edit'))
  assert.equal(session.save(), saving)
  assert.equal(calls, 1)
  release()
  await saving
  assert.equal(session.cell('owner-0').input, 'Newer edit')
  assert.deepEqual(session.getSnapshot().dirty, ['owner-0'])
  assert.equal((await repository.get(job.id)).customer.owners[0].name.value, 'First edit')
  await session.save()
  assert.equal((await repository.get(job.id)).customer.owners[0].name.value, 'Newer edit')
  assert.equal(session.getSnapshot().dirty.length, 0)
})

test('failed transactions preserve edits and new contact IDs through explicit retry', async (t) => {
  const { repository, session, job } = await setup(t)
  const candidates = []
  const original = repository.save.bind(repository)
  t.mock.method(repository, 'save', async (candidate) => { candidates.push(candidate); return original(candidate) })
  const fail = t.mock.method(IDBObjectStore.prototype, 'put', () => { throw new DOMException('Full', 'QuotaExceededError') })
  session.edit('phone-primary', cell('555-0101'))
  await session.save()
  assert.equal(session.getSnapshot().error.code, 'quota_exceeded')
  assert.equal(session.getSnapshot().dirty.length, 1)
  assert.equal((await repository.get(job.id)).customer.contacts.length, 0)
  fail.mock.restore()
  await session.retry()
  assert.equal(session.getSnapshot().error, null)
  assert.equal(candidates[0].customer.contacts[0].id, candidates[1].customer.contacts[0].id)
  assert.equal((await repository.get(job.id)).customer.contacts.length, 1)
})

test('invalid values block saving, preserve raw input and recover after correction', async (t) => {
  const { session, saves } = await setup(t)
  session.edit('/household/bedrooms', cell('1.2'))
  await session.save()
  assert.ok(session.getSnapshot().errors['/household/bedrooms'])
  assert.equal(saves(), 0)
  assert.equal(session.cell('/household/bedrooms').input, '1.2')
  session.edit('/household/bedrooms', cell('2'))
  await session.save()
  assert.deepEqual(session.getSnapshot().errors, {})
  assert.equal(saves(), 1)
})

test('conflicts require reviewed latest data, preserve unrelated changes, and recheck revisions', async (t) => {
  const { session, repository, job } = await setup(t)
  session.edit('owner-0', cell('Local owner'))
  session.edit('phone-primary', cell('555-0111'))
  const newer = applyEdits(await repository.get(job.id), { '/property/city': cell('Remote city'), 'owner-0': cell('Remote owner') }, ids).job
  await repository.save(newer)
  await session.save()
  assert.equal(session.getSnapshot().error.code, 'conflict')
  assert.equal(session.cell('owner-0').input, 'Local owner')
  assert.throws(() => session.applyReviewed(), /Review/)
  await session.reviewLatest()
  assert.equal(session.getSnapshot().review.customer.owners[0].name.value, 'Remote owner')
  const another = applyEdits(await repository.get(job.id), { '/notes/mechanical': cell('New remote note') }, ids).job
  await repository.save(another)
  await session.applyReviewed()
  assert.equal(session.getSnapshot().error.code, 'conflict', 'Second concurrent update was overwritten')
  await session.reviewLatest()
  await session.applyReviewed()
  const final = await repository.get(job.id)
  assert.equal(final.customer.owners[0].name.value, 'Local owner')
  assert.equal(final.property.city.value, 'Remote city')
  assert.equal(final.notes.mechanical.value, 'New remote note')
  assert.equal(contactFor(final, 'phone', true).value.value, '555-0111')
})

test('refresh during a dirty edit reports conflict without replacing input', async (t) => {
  const { session, repository, job } = await setup(t)
  session.edit('owner-0', cell('Local pending'))
  await repository.save(applyEdits(await repository.get(job.id), { '/property/city': cell('Elsewhere') }, ids).job)
  await session.load()
  assert.equal(session.getSnapshot().error.code, 'conflict')
  assert.equal(session.cell('owner-0').input, 'Local pending')
  assert.equal(session.getSnapshot().base.revision, job.revision)
})

test('stale read completion cannot roll back a committed save', async (t) => {
  const { session, repository, job } = await setup(t)
  let release
  t.mock.method(repository, 'get', () => new Promise((resolve) => { release = () => resolve(job) }))
  const reading = session.load()
  session.edit('owner-0', cell('Latest saved'))
  await session.save()
  release()
  await reading
  assert.equal(session.getSnapshot().read.data.customer.owners[0].name.value, 'Latest saved')
})

test('deleted jobs clear clean caches, retain dirty drafts, and are never recreated', async (t) => {
  const clean = await setup(t)
  await clean.repository.delete(clean.job.id, clean.job.revision)
  await clean.session.load()
  assert.equal(clean.session.getSnapshot().base, null)
  assert.deepEqual(clean.session.getSnapshot().read, { status: 'ready', data: null })
  const { session, repository, job } = await setup(t)
  session.edit('owner-0', cell('Retained edit'))
  await repository.delete(job.id, job.revision)
  await session.save()
  assert.equal(session.getSnapshot().error.code, 'not_found')
  await session.reviewLatest()
  assert.equal(session.getSnapshot().error.code, 'not_found')
  assert.equal(session.cell('owner-0').input, 'Retained edit')
  assert.equal((await repository.list()).length, 0)
})

test('separate job sessions cannot leak drafts or save into another job', async (t) => {
  const { session, repository, job } = await setup(t)
  const second = await repository.create(starter())
  const other = new JobSession(second.id, repository, () => {})
  t.after(() => other.pause())
  await other.load()
  session.edit('owner-0', cell('Only first job'))
  other.edit('owner-0', cell('Only second job'))
  await Promise.all([session.save(), other.save()])
  assert.equal((await repository.get(job.id)).customer.owners[0].name.value, 'Only first job')
  assert.equal((await repository.get(second.id)).customer.owners[0].name.value, 'Only second job')
})

test('acknowledged empty text reflects canonical unanswered state without replacing raw input', async (t) => {
  const { session, repository, job } = await setup(t)
  session.edit('/property/addressLine2', cell('  '))
  await session.save()
  assert.equal((await repository.get(job.id)).property.addressLine2.state, 'unanswered')
  assert.equal(session.cell('/property/addressLine2').state, 'unanswered')
  assert.equal(session.cell('/property/addressLine2').input, '  ')
  assert.equal(session.getSnapshot().dirty.length, 0)
})

test('failed conflict-review reads are explicit and preserve all edits for recovery', async (t) => {
  const { session, repository, job } = await setup(t)
  session.edit('owner-0', cell('Retained owner'))
  await repository.save(applyEdits(job, { '/property/city': cell('Remote update') }, ids).job)
  await session.save()
  const failedRead = t.mock.method(repository, 'get', async () => { throw new Error('Read denied') })
  await session.reviewLatest()
  assert.match(session.getSnapshot().error.message, /Read denied/)
  assert.equal(session.getSnapshot().review, null)
  assert.equal(session.cell('owner-0').input, 'Retained owner')
  failedRead.mock.restore()
  await session.retry()
  assert.equal(session.getSnapshot().error.code, 'conflict')
  await session.reviewLatest()
  await session.applyReviewed()
  assert.equal((await repository.get(job.id)).customer.owners[0].name.value, 'Retained owner')
})
