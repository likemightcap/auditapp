import assert from 'node:assert/strict'
import test from 'node:test'
import { IDBFactory, IDBObjectStore } from 'fake-indexeddb'
import { contactFor, fieldById, jobFieldKey } from '../src/audit-shell/job-info/fields.ts'
import { buildNewJob, emptyNewJob, fieldText, isNewJobDirty, jobAddress, jobCustomer, jobStatus, storageMessage, submissionStatus, validateNewJob } from '../src/audit-shell/jobs/jobDetails.ts'
import { parseAuditJob } from '../src/domain/audit/model.ts'
import { IndexedDbAuditRepository } from '../src/repositories/IndexedDbAuditRepository.ts'
import { AuditRepositoryError } from '../src/repositories/AuditRepository.ts'

const starter = { ...emptyNewJob, customerName: ' Test Customer ', addressLine1: ' 100 Sample Street ' }

test('creation requires only approved starter fields and validates calendar dates', () => {
  assert.deepEqual(validateNewJob(emptyNewJob), { customerName: 'Enter the customer name.', addressLine1: 'Enter the street address.' })
  assert.deepEqual(validateNewJob({ ...starter, customerEmail: 'not an email' }), { customerEmail: 'Enter an email address with a name and domain.' })
  assert.deepEqual(validateNewJob({ ...starter, jobTemplate: 'made_up', jobStage: 'nowhere' }),
    { jobTemplate: 'Choose a job template.', jobStage: 'Choose a job stage.' })
  assert.deepEqual(validateNewJob(starter), {})
  assert.deepEqual(validateNewJob({ ...starter, auditDate: '2028-02-29' }), {})
  for (const auditDate of ['2026-02-29', '2026-04-31', 'not a date', '10/18/2026']) {
    assert.ok(validateNewJob({ ...starter, auditDate }).auditDate)
  }
  assert.throws(() => buildNewJob({ ...starter, customerName: ' \t ' }), /customer name/)
})

test('starter maps to the canonical aggregate with manual provenance and no speculative defaults', () => {
  const job = buildNewJob(starter)
  assert.deepEqual(parseAuditJob(job), job)
  assert.equal(job.customer.owners[0].name.value, 'Test Customer')
  assert.equal(job.property.addressLine1.value, '100 Sample Street')
  assert.equal(job.property.addressLine1.provenance.source, 'manual')
  for (const field of [job.property.city, job.property.state, job.property.postalCode, job.auditMetadata.auditDate,
    job.auditMetadata.auditor, job.household.occupants, job.building.homeType]) {
    assert.deepEqual(field, { state: 'unanswered' })
  }
  assert.deepEqual([job.auditMetadata.jobTemplate.value, job.auditMetadata.stage.value], ['standard_audit', 'audit'])
  assert.deepEqual(job.customer.contacts, [])
  assert.equal(job.status, 'draft')
  assert.equal(job.revision, 0)
  assert.deepEqual(job.layoutReference, { state: 'unassociated', snapshotId: null, originalProjectId: null })
  assert.equal(job.integrations.snuggpro.jobId, null)
  assert.equal(job.integrations.servicetitan.jobId, null)
})

test('onboarding fields carry over to the Job section fields', () => {
  const job = buildNewJob({ ...starter, customerPhone: ' (555) 010-0100 ', customerEmail: ' owner@example.test ', auditor: ' Pat Auditor ',
    auditDate: '2026-10-18', jobStage: 'lead' })
  assert.equal(job.auditMetadata.stage.value, 'lead')
  assert.equal(job.auditMetadata.auditor.value, 'Pat Auditor')
  const phone = contactFor(job, 'phone', true), email = contactFor(job, 'email', true)
  assert.equal(phone.value.value, '(555) 010-0100')
  assert.equal(email.value.value, 'owner@example.test')
  assert.equal(jobFieldKey(job, fieldById('phone-primary')), `/customer/contacts/${encodeURIComponent(phone.id)}/value`)
  assert.equal(fieldById('phone-primary').get(job).value, '(555) 010-0100')
  assert.equal(fieldById('email-primary').get(job).value, 'owner@example.test')
  assert.equal(fieldById('/auditMetadata/auditor').get(job).value, 'Pat Auditor')
  assert.equal(fieldById('/auditMetadata/stage').get(job).value, 'lead')
  assert.deepEqual(parseAuditJob(job), job)
  assert.equal(isNewJobDirty(emptyNewJob), false)
  assert.equal(isNewJobDirty({ ...emptyNewJob, jobStage: 'lead' }), true)
})

test('optional values preserve postal leading zeros and audit date without timezone conversion', () => {
  const job = buildNewJob({ ...starter, addressLine2: ' Unit 0 ', city: 'Example', state: 'NJ', postalCode: '00123', auditDate: '2026-10-18' })
  assert.equal(job.property.postalCode.value, '00123')
  assert.equal(job.auditMetadata.auditDate.value, '2026-10-18')
  assert.equal(jobAddress(job), '100 Sample Street, Unit 0, Example, NJ, 00123')
  assert.equal(jobCustomer(job), 'Test Customer')
  assert.equal(jobStatus(job), 'Draft')
  assert.equal(submissionStatus(job), 'Not submitted')
  job.status = 'submitted'
  assert.equal(submissionStatus(job), 'Marked submitted')
})

test('retry preserves IDs and creation time without mutating the previous candidate', () => {
  const first = buildNewJob({ ...starter, city: 'First city' })
  const retry = buildNewJob({ ...starter, customerName: 'Changed name' }, first)
  assert.equal(retry.id, first.id)
  assert.equal(retry.customer.owners[0].id, first.customer.owners[0].id)
  assert.equal(retry.createdAt, first.createdAt)
  assert.equal(first.customer.owners[0].name.value, 'Test Customer')
  assert.deepEqual(retry.property.city, { state: 'unanswered' })
  assert.notEqual(buildNewJob(starter).id, first.id)
  assert.throws(() => buildNewJob(starter, { ...first, revision: 1 }), /unsaved/)
})

test('read-only presentation distinguishes missing, unknown, not observed, and not applicable', () => {
  assert.equal(fieldText({ state: 'unanswered' }), 'Not entered')
  assert.equal(fieldText({ state: 'unknown', reason: '' }), 'Unknown')
  assert.equal(fieldText({ state: 'not_observed', reason: '' }), 'Not observed')
  assert.equal(fieldText({ state: 'not_applicable', reason: '' }), 'Not applicable')
  assert.equal(fieldText({ state: 'answered', value: '0', provenance: null }), '0')
  assert.equal(fieldText({ state: 'answered', value: '', provenance: null }), 'Empty value')
})

test('all repository failures have explicit, non-success UI messages', () => {
  for (const code of ['unavailable', 'blocked', 'closed', 'quota_exceeded', 'conflict', 'not_found', 'invalid_data', 'unsupported_schema', 'storage_failure']) {
    assert.ok(storageMessage(new AuditRepositoryError(code, 'Test')).length > 25)
  }
  assert.match(storageMessage(new Error('Unexpected')), /No success is confirmed/)
})

test('starter jobs persist, reopen, sort by modification, and remain isolated without writes on open', async () => {
  const factory = new IDBFactory()
  const options = { indexedDB: factory, databaseName: 'audit-app-audit-records-test-job-flow' }
  const repository = new IndexedDbAuditRepository(options)
  const first = await repository.create(buildNewJob({ ...starter, customerName: 'Customer A', addressLine1: '1 Sample Street' }))
  const second = await repository.create(buildNewJob({ ...starter, customerName: 'Customer B', addressLine1: '2 Sample Street' }))
  repository.close()
  const reopened = new IndexedDbAuditRepository(options)
  try {
    assert.deepEqual(await reopened.get(first.id), first)
    assert.deepEqual(await reopened.get(second.id), second)
    assert.equal(await reopened.get('missing'), null)
    const list = await reopened.list()
    assert.equal(list.length, 2)
    assert.deepEqual(list.map(j => j.id), [first, second].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || a.id.localeCompare(b.id)).map(j => j.id))
    assert.equal((await reopened.get(first.id)).revision, 1)
    assert.equal((await reopened.get(first.id)).updatedAt, first.updatedAt)
  } finally { reopened.close() }
})

test('failed create is not listed, and retry commits the same ID exactly once', async (t) => {
  const repository = new IndexedDbAuditRepository({ indexedDB: new IDBFactory(), databaseName: 'audit-app-audit-records-test-job-retry' })
  const candidate = buildNewJob(starter)
  const fail = t.mock.method(IDBObjectStore.prototype, 'add', () => { throw new DOMException('Full', 'QuotaExceededError') })
  await assert.rejects(repository.create(candidate), { code: 'quota_exceeded' })
  fail.mock.restore()
  assert.equal((await repository.list()).length, 0)
  const saved = await repository.create(buildNewJob(starter, candidate))
  assert.equal(saved.id, candidate.id)
  assert.equal((await repository.list()).length, 1)
  await assert.rejects(repository.create(candidate), { code: 'conflict' })
  assert.equal((await repository.list()).length, 1)
  repository.close()
})
