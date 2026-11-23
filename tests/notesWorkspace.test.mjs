import assert from 'node:assert/strict'
import test from 'node:test'
import { IDBFactory } from 'fake-indexeddb'
import { answered } from '../src/domain/audit/fields.ts'
import { createAuditJob, distributionSchema, hvacSchema } from '../src/domain/audit/model.ts'
import { applyNoteEdits, noteBindings } from '../src/audit-shell/attachments/noteBindings.ts'
import { IndexedDbAuditRepository } from '../src/repositories/IndexedDbAuditRepository.ts'
import { decodeAuditRecord } from '../src/repositories/auditMigrations.ts'

test('legacy Job and record notes stay authoritative; general and floor notes are stable scoped values', async t => {
  const repository = new IndexedDbAuditRepository({ indexedDB: new IDBFactory() })
  t.after(() => repository.close())
  const job = createAuditJob()
  job.notes.general = answered('Original customer note')
  const duct = distributionSchema.create()
  duct.notes = answered('Original duct note')
  job.distributionSystems.push(duct)
  const equipment = hvacSchema.create()
  equipment.category = answered('heating_cooling')
  job.hvacSystems.push(equipment)
  const legacy = { ...job, schemaVersion: 10 }
  delete legacy.contextualNotes
  const saved = await repository.create(decodeAuditRecord(legacy))
  const groups = ['heating', 'cooling', 'distribution'].map(id => ({ id, navLabel: id }))
  const hvac = noteBindings(saved, 'hvac-dhw', groups)
  assert.equal(hvac.filter(item => item.recordId === equipment.id).length, 1)
  const bound = hvac.find(item => item.recordId === duct.id)
  assert.equal(bound.subsection, 'distribution')
  applyNoteEdits(saved, 'hvac-dhw', groups, [{ key: bound.key, original: bound.read, text: 'Edited from Notes' }], () => true)
  const floor = { id: 'floor:level', floorId: 'level', navLabel: 'Attic' }
  applyNoteEdits(saved, 'layout', [floor], [{ key: 'general:floor:level', original: { state: 'unanswered' }, text: 'Floor note' }], () => true)
  const committed = await repository.save(saved)
  const reread = await repository.get(committed.id)
  assert.equal(reread.distributionSystems[0].notes.value, 'Edited from Notes')
  assert.equal(reread.contextualNotes.length, 1)
  assert.equal(noteBindings(reread, 'layout', [{ ...floor, navLabel: 'Renamed' }])[0].read.value, 'Floor note')
  assert.equal(noteBindings(reread, 'job', []).find(item => item.key === '/notes/general').read.value, 'Original customer note')
  assert.throws(() => applyNoteEdits(reread, 'hvac-dhw', groups, [{ key: bound.key, original: bound.read, text: 'Stale draft' }], () => true), /changed elsewhere/)
  assert.throws(() => applyNoteEdits(reread, 'hvac-dhw', groups, [{ key: bound.key, original: bound.read, text: 'Managed' }], () => false), /managed/)
})
