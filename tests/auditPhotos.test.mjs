import assert from 'node:assert/strict'
import test from 'node:test'
import { IDBFactory } from 'fake-indexeddb'
import { createAuditJob } from '../src/domain/audit/model.ts'
import { IndexedDbAuditRepository } from '../src/repositories/IndexedDbAuditRepository.ts'

test('local images persist outside audit JSON and assignments isolate jobs and sections', async t => {
  const indexedDB = new IDBFactory()
  const first = new IndexedDbAuditRepository({ indexedDB })
  const a = await first.create(createAuditJob())
  const b = await first.create(createAuditJob())
  const scope = { jobId: a.id, section: 'building', subsectionId: 'foundation', recordId: 'assessment' }
  const files = ['wall.jpg', 'door.jpg'].map(name => new File(['image'], name, { type: 'image/jpeg' }))
  await first.importPhotos(scope, [], 'file-picker')
  assert.deepEqual(await first.listPhotos(scope), [])
  await assert.rejects(first.importPhotos(scope, [...files, new File(['document'], 'bill.pdf', { type: 'application/pdf' })], 'file-picker'), /choose a non-empty/)
  assert.deepEqual(await first.listPhotos(scope), [])
  await first.importPhotos(scope, files, 'file-picker')
  first.close()

  const second = new IndexedDbAuditRepository({ indexedDB })
  t.after(() => second.close())
  assert.deepEqual(await second.get(a.id), a)
  assert.deepEqual(await second.listPhotos({ ...scope, section: 'envelope' }), [])
  assert.deepEqual(await second.listPhotos({ ...scope, jobId: b.id }), [])
  const items = await second.listPhotos(scope)
  assert.deepEqual(items.map(item => item.asset.filename).sort(), ['door.jpg', 'wall.jpg'])
  assert.equal(await items[0].image.text(), 'image')
  assert.equal(items[0].assignment.recordId, 'assessment')
  assert.equal(items[0].assignment.subsectionId, 'foundation')
  assert.equal(items[0].asset.source.storage, 'local-only')
  assert.equal('externalPhotoId' in items[0].asset.source, false)
  await assert.rejects(second.unassignPhoto({ ...scope, jobId: b.id }, items[0].assignment.id), { code: 'not_found' })
  await second.unassignPhoto(scope, items[0].assignment.id)
  assert.equal((await second.listPhotos(scope)).length, 1)
  assert.equal(await files[0].text(), 'image')
  await second.delete(a.id, a.revision)
  assert.deepEqual(await second.listPhotos(scope), [])
  await assert.rejects(second.importPhotos(scope, files, 'file-picker'), { code: 'not_found' })
})
