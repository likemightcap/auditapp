import test from 'node:test'
import assert from 'node:assert/strict'
import { ceilingSchema, createAuditJob } from '../src/domain/audit/model.ts'
import { answered } from '../src/domain/audit/fields.ts'
import { evaluateCompletion, resolveCompletionProfile } from '../src/domain/validation/completion.ts'
import { IndexedDbAuditRepository } from '../src/repositories/IndexedDbAuditRepository.ts'
import { IDBFactory } from 'fake-indexeddb'

const rule = { id: 'policy-v', version: 1, requirement: field =>
  field.path === '/building/includesBasement' ? 'definitive' :
    field.path === '/building/yearBuilt' ? 'observation' : null }

test('pinned profile resolution, explicit response policies and zero/false', () => {
  const job = createAuditJob()
  assert.equal(resolveCompletionProfile(job, [rule]), null)
  job.review.profileId = rule.id
  job.review.profileVersion = rule.version
  assert.equal(resolveCompletionProfile(job, [{ ...rule, version: 2 }, rule]), rule)
  job.building.includesBasement = answered(false)
  job.building.yearBuilt = { state: 'not_observed', reason: '' }
  const result = evaluateCompletion(job, rule)
  assert.deepEqual([result.overall.satisfied, result.overall.applicableRequired, result.overall.percentage], [2, 2, 100])
  assert.equal(result.canComplete, true)
  job.building.includesBasement = { state: 'unknown', reason: '' }
  assert.equal(evaluateCompletion(job, rule).canComplete, false)
  job.building.floorsAboveGrade = answered(0)
  assert.equal(evaluateCompletion(job, { ...rule, requirement: field => field.path === '/building/floorsAboveGrade' ? 'definitive' : null }).units[0].satisfied, true)
})

test('policy-defined record and evidence units share the denominator; evidence cannot be fabricated', () => {
  const job = createAuditJob()
  const policy = { ...rule, requirement: () => null, units: () => [
    { key: 'attic-record', kind: 'record', module: 'envelope', path: '/envelope/ceilings', entityId: null,
      label: 'Record an attic assembly', applicability: 'applicable', satisfied: true },
    { key: 'required-photo', kind: 'evidence', module: 'envelope', path: '/envelope/ceilings', entityId: null,
      label: 'Photo', applicability: 'applicable', satisfied: true },
  ] }
  const result = evaluateCompletion(job, policy)
  assert.equal(result.overall.percentage, 50)
  assert.equal(result.canComplete, false)
  assert.throws(() => evaluateCompletion(job, { ...policy, units: () => [...policy.units(), policy.units()[0]] }), /Duplicate completion unit/)
})

test('conditional repeatable assembly requirements use stable IDs and respond to additions and removals', () => {
  const job = createAuditJob()
  const policy = { ...rule, requirement: field => field.key === 'envelope.ceilings.*.notes' ? 'definitive' : null,
    applies: (_, audit) => audit.building.includesBasement.state === 'answered' ?
      audit.building.includesBasement.value ? 'applicable' : 'inapplicable' : 'undetermined' }
  const a = ceilingSchema.create(), b = ceilingSchema.create()
  a.notes = answered('Observed')
  job.envelope.ceilings.push(a, b)
  job.envelope.scope.attics = answered(true)
  assert.equal(evaluateCompletion(job, policy).overall.percentage, null)
  job.building.includesBasement = answered(true)
  const result = evaluateCompletion(job, policy)
  assert.equal(result.modules.envelope.percentage, 50)
  assert.deepEqual(result.units.map(unit => unit.entityId), [a.id, b.id])
  job.envelope.ceilings.pop()
  assert.equal(evaluateCompletion(job, policy).modules.envelope.percentage, 100)
  job.building.includesBasement = answered(false)
  assert.equal(evaluateCompletion(job, policy).overall.applicableRequired, 0)
})

test('completion is revision-safe, persists, can reopen, and edits return it to in progress', async () => {
  const repo = new IndexedDbAuditRepository({ indexedDB: new IDBFactory() })
  try {
    const job = createAuditJob()
    job.review.profileId = rule.id
    job.review.profileVersion = rule.version
    let saved = await repo.create(job)
    await assert.rejects(repo.setLocalCompletion(saved.id, saved.revision, 'complete', rule), { code: 'invalid_data' })
    saved.building.includesBasement = answered(false)
    saved.building.yearBuilt = answered(1995)
    saved = await repo.save(saved)
    await assert.rejects(repo.setLocalCompletion(saved.id, saved.revision - 1, 'complete', rule), { code: 'conflict' })
    saved = await repo.setLocalCompletion(saved.id, saved.revision, 'complete', rule)
    assert.equal((await repo.get(saved.id)).status, 'complete')
    saved = await repo.setLocalCompletion(saved.id, saved.revision, 'reopen', null)
    assert.equal(saved.status, 'in_progress')
    saved = await repo.setLocalCompletion(saved.id, saved.revision, 'complete', rule)
    saved.building.yearBuilt = { state: 'unanswered' }
    assert.equal((await repo.save(saved)).status, 'in_progress')
  } finally { repo.close() }
})
