import assert from 'node:assert/strict'
import test from 'node:test'
import { IDBFactory, IDBObjectStore } from 'fake-indexeddb'
import { createServer } from 'vite'
import react from '@vitejs/plugin-react'
import { createAuditJob } from '../src/domain/audit/model.ts'
import { answered } from '../src/domain/audit/fields.ts'
import { IndexedDbAuditRepository } from '../src/repositories/IndexedDbAuditRepository.ts'
import { LayoutSession } from '../src/layout/LayoutSession.ts'
import { parseLayoutProject } from '../src/layout/layoutDocument.ts'
import { mapHref, parseMapRoute, parseLayoutReturn, returnHref, jobLayoutLabel, shouldReloadForServiceWorker } from '../src/layout/navigation.ts'
import { JobSession } from '../src/audit-shell/job-info/JobSession.ts'
import { exportProjectAsJson, importProjectFromJson } from '../src/utils/persistence.ts'

let server, reducer, initial
test.before(async () => {
  server = await createServer({ configFile: false, plugins: [react()], server: { middlewareMode: true, hmr: false, watch: null } })
  const module = await server.ssrLoadModule('/src/state/editorReducer.ts')
  reducer = module.editorReducer
  initial = module.createInitialEditorState
})
test.after(async () => { await server?.close() })
function setup(t, factory = new IDBFactory(), name = `audit-app-audit-records-test-layout-${crypto.randomUUID()}`) {
  const repo = new IndexedDbAuditRepository({ indexedDB: factory, databaseName: name })
  t.after(() => repo.close())
  return { repo, factory, name }
}
const addFloor = (state) => reducer(state, { type: 'ADD_LEVEL', floorName: '1ST FLOOR', floorPreset: 'FIRST_FLOOR', unconditioned: false })
const rect = { id: 'rect', type: 'rectangle', x: 0, y: 0, width: 10, height: 12, rotation: 0, label: 'Test room', metadata: { ceilingType: 'standard', standardHeightFt: 8 } }

test('v1 migration preserves every existing record and creates an empty layout store', async (t) => {
  const factory = new IDBFactory(), name = 'audit-app-audit-records-test-layout-migration'
  const jobs = [createAuditJob(), createAuditJob()]
  jobs[0].household.occupants = answered(0)
  jobs[0].household.hoa = answered(false)
  jobs[1].household.occupants = { state: 'unknown', reason: 'Unconfirmed' }
  const db = await new Promise((resolve, reject) => {
    const request = factory.open(name, 1)
    request.onupgradeneeded = () => {
      const store = request.result.createObjectStore('jobs', { keyPath: 'id' })
      store.createIndex('updatedAt', 'updatedAt'); store.createIndex('status', 'status')
      jobs.forEach((job) => store.add(job))
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
  db.close()
  const { repo } = setup(t, factory, name)
  for (const job of jobs) {
    assert.deepEqual(await repo.get(job.id), job)
    assert.equal(await repo.getLayout(job.id), null)
  }
})

test('layout association is atomic, isolated by job ID, and restored across repository reopen with multiple floors', async (t) => {
  const { repo, factory, name } = setup(t)
  const a = await repo.create(createAuditJob()), b = await repo.create(createAuditJob())
  let state = addFloor(initial())
  state = reducer(state, { type: 'ADD_LEVEL', floorName: '2ND FLOOR', floorPreset: 'SECOND_FLOOR', unconditioned: false })
  const doc = await repo.saveLayout(a.id, null, state.project)
  const linked = await repo.get(a.id)
  assert.equal(linked.layoutReference.snapshotId, doc.id)
  assert.equal(linked.revision, a.revision + 1)
  assert.equal(await repo.getLayout(b.id), null)
  assert.deepEqual(await repo.get(b.id), b)
  await assert.rejects(repo.saveLayout(b.id, doc, state.project), { code: 'conflict' })
  const reopened = setup(t, factory, name).repo
  assert.deepEqual(await reopened.getLayout(a.id), doc)
  assert.equal(doc.project.floors.length, 2)
  await assert.rejects(repo.getLayout('missing'), { code: 'not_found' })
})

test('failed association transaction leaves both the audit record and layout store unchanged', async (t) => {
  const { repo } = setup(t)
  const job = await repo.create(createAuditJob())
  const put = IDBObjectStore.prototype.put
  const mock = t.mock.method(IDBObjectStore.prototype, 'put', function (...args) {
    if (this.name === 'jobs') throw new DOMException('Full', 'QuotaExceededError')
    return put.apply(this, args)
  })
  await assert.rejects(repo.saveLayout(job.id, null, addFloor(initial()).project), { code: 'quota_exceeded' })
  mock.mock.restore()
  assert.deepEqual(await repo.get(job.id), job)
  assert.equal(await repo.getLayout(job.id), null)
})

test('layout revisions reject concurrent tabs, duplicate creation, association edits, and deleted jobs', async (t) => {
  const { repo } = setup(t)
  const job = await repo.create(createAuditJob())
  const project = addFloor(initial()).project
  const first = await repo.saveLayout(job.id, null, project)
  const second = await repo.saveLayout(job.id, first, { ...project, orientation: 'N' })
  await assert.rejects(repo.saveLayout(job.id, first, project), { code: 'conflict' })
  await assert.rejects(repo.saveLayout(job.id, null, project), { code: 'conflict' })
  assert.deepEqual(await repo.getLayout(job.id), second)
  const linked = await repo.get(job.id)
  await assert.rejects(repo.save({ ...linked, layoutReference: job.layoutReference }), { code: 'conflict' })
  await repo.delete(job.id, linked.revision)
  await assert.rejects(repo.saveLayout(job.id, second, project), { code: 'not_found' })
  await assert.rejects(repo.getLayout(job.id), { code: 'not_found' })
})

test('snapshot validation preserves legacy JSON and rejects malformed geometry before replacement', () => {
  const project = addFloor(initial()).project
  project.floors[0].entities.push(rect)
  project.metadata.extra = null
  assert.deepEqual(parseLayoutProject(JSON.parse(exportProjectAsJson(project))), project)
  assert.deepEqual(importProjectFromJson(exportProjectAsJson(project)), project)
  const invalid = structuredClone(project)
  invalid.floors[0].entities[0].width = NaN
  assert.throws(() => parseLayoutProject(invalid), /finite/)
  assert.throws(() => parseLayoutProject({ ...project, activeFloorId: 'other' }), /Active level/)
  assert.throws(() => parseLayoutProject({ ...project, floors: [...project.floors, ...project.floors] }), /Duplicate ID/)
  const wall = structuredClone(project)
  wall.floors[0].wallSegments.push({ id: 'wall', startPointId: 'missing', endPointId: 'missing2' })
  assert.throws(() => parseLayoutProject(wall), /Missing endpoint/)
  assert.throws(() => parseLayoutProject({ floors: [] }), /Expected/)
  assert.throws(() => parseLayoutProject({ ...project, futureFormat: true }), /Unsupported property/)
  const invalidHeight = structuredClone(project)
  invalidHeight.floors[0].entities[0].metadata.standardHeightFt = 'not a height'
  assert.throws(() => parseLayoutProject(invalidHeight), /finite geometry/)
})

test('concurrent first saves create exactly one linked document and normal autosave runs without manual flush', async (t) => {
  const { repo } = setup(t), job = await repo.create(createAuditJob())
  const project = addFloor(initial()).project
  const results = await Promise.allSettled([repo.saveLayout(job.id, null, project), repo.saveLayout(job.id, null, project)])
  assert.equal(results.filter(({ status }) => status === 'fulfilled').length, 1)
  assert.equal(results.find(({ status }) => status === 'rejected').reason.code, 'conflict')
  const doc = await repo.getLayout(job.id)
  const session = new LayoutSession(job.id, 'Test', repo, doc, project)
  t.after(() => session.pause())
  session.observe({ ...project, orientation: 'NE' })
  await new Promise((resolve) => setTimeout(resolve, 450))
  assert.equal(session.getSnapshot().status, 'saved')
  assert.equal((await repo.getLayout(job.id)).project.orientation, 'NE')
})

test('committed reducer edits including undo and redo autosave, while cancel restores the last saved snapshot', async (t) => {
  const { repo } = setup(t)
  const job = await repo.create(createAuditJob())
  let state = initial(), busy = false
  const session = new LayoutSession(job.id, 'Test', repo, null, state.project)
  t.after(() => session.pause())
  session.registerActivity('edit', () => busy)
  state = addFloor(state); session.observe(state.project); await session.flush()
  const before = state
  busy = true
  state = reducer(state, { type: 'UPSERT_ENTITY', entity: rect })
  session.observe(state.project)
  await assert.rejects(session.flush(), /Finish or cancel/)
  assert.equal((await repo.getLayout(job.id)).project.floors[0].entities.length, 0)
  state = reducer(state, { type: 'CANCEL_ACTIVE_FLOOR_ENTITY_EDITS', projectSnapshot: before.project, historyPastLength: before.historyPast.length, historyFuture: before.historyFuture })
  busy = false; session.observe(state.project); await session.flush()
  assert.equal((await repo.getLayout(job.id)).revision, 1)
  state = reducer(state, { type: 'UPSERT_ENTITY', entity: rect })
  session.observe(state.project); await session.flush()
  assert.equal((await repo.getLayout(job.id)).project.floors[0].entities.length, 1)
  state = reducer(state, { type: 'UNDO' }); session.observe(state.project); await session.flush()
  assert.equal((await repo.getLayout(job.id)).project.floors[0].entities.length, 0)
  state = reducer(state, { type: 'REDO' }); session.observe(state.project); await session.flush()
  assert.equal((await repo.getLayout(job.id)).project.floors[0].entities.length, 1)
})

test('autosave serializes in-flight changes and retains failures until explicit retry', async (t) => {
  const { repo } = setup(t)
  const job = await repo.create(createAuditJob())
  let resolveSave, calls = 0, active = 0, max = 0, fail = false
  const adapter = {
    getLayout: (id) => repo.getLayout(id),
    async saveLayout(...args) {
      calls++; active++; max = Math.max(max, active)
      try {
        if (fail) throw new Error('Simulated storage error')
        if (calls === 1) await new Promise((resolve) => { resolveSave = resolve })
        return await repo.saveLayout(...args)
      } finally { active-- }
    },
  }
  const state = initial(), project = addFloor(state).project
  const session = new LayoutSession(job.id, 'Test', adapter, null, state.project)
  t.after(() => session.pause())
  session.observe(project)
  const saving = session.flush()
  session.observe({ ...project, orientation: 'N' })
  resolveSave()
  await saving
  assert.equal(max, 1); assert.equal(calls, 2)
  assert.equal((await repo.getLayout(job.id)).project.orientation, 'N')
  fail = true; session.observe({ ...project, orientation: 'E' })
  await assert.rejects(session.flush(), /Simulated/)
  assert.equal(session.getSnapshot().status, 'error')
  assert.equal(session.hasUnsaved(), true)
  assert.equal((await repo.getLayout(job.id)).project.orientation, 'N')
  fail = false; await session.retry(); await session.flush()
  assert.equal((await repo.getLayout(job.id)).project.orientation, 'E')
})

test('pointer/PDF intermediate states never become the committed snapshot even across debounce delays', async (t) => {
  const { repo } = setup(t), job = await repo.create(createAuditJob())
  const project = addFloor(initial()).project
  const doc = await repo.saveLayout(job.id, null, project)
  const session = new LayoutSession(job.id, 'Test', repo, doc, project)
  t.after(() => session.pause())
  let busy = true
  session.registerActivity('transaction', () => busy)
  session.observe({ ...project, orientation: 'N' })
  await new Promise((resolve) => setTimeout(resolve, 400))
  assert.deepEqual(await repo.getLayout(job.id), doc)
  busy = false; session.observe(project); await session.flush()
  assert.deepEqual(await repo.getLayout(job.id), doc)
})

test('audit departure flush includes the focused text draft and blocks invalid values or save failures', async (t) => {
  const { repo } = setup(t), job = await repo.create(createAuditJob())
  const session = new JobSession(job.id, repo, () => {})
  t.after(() => session.pause())
  await session.load()
  session.focus('/property/city')
  session.edit('/property/city', { state: 'answered', input: 'Updated city', reason: '' })
  await session.flush()
  assert.equal((await repo.get(job.id)).property.city.value, 'Updated city')
  session.edit('/household/bedrooms', { state: 'answered', input: '1.2', reason: '' })
  await assert.rejects(session.flush(), /Correct/)
  assert.equal(session.getSnapshot().dirty.length, 1)
})

test('navigation is internal, job-bound, source-independent, and service-worker reloads remain standalone-only', () => {
  const id = 'opaque/job ?#'
  assert.deepEqual(parseMapRoute(mapHref(id).split('index.html')[1]), { mode: 'job', jobId: id })
  for (const hash of ['#/audit-layout', '#/audit-layout/%', '#/audit-layout/preview', '#/audit-layout/a/extra']) {
    assert.equal(parseMapRoute(hash).mode, 'invalid')
    assert.equal(shouldReloadForServiceWorker(hash), false)
  }
  assert.equal(shouldReloadForServiceWorker(''), true)
  assert.equal(shouldReloadForServiceWorker('#/audit-layout/a'), false)
  const context = parseLayoutReturn({ jobId: id, section: 'job', subsection: 'household', scrollTop: 240 })
  assert.equal(returnHref(id, context), `./audit.html#/jobs/${encodeURIComponent(id)}/job`)
  assert.equal(returnHref('other', context), './audit.html#/jobs/other')
  assert.throws(() => parseLayoutReturn({ jobId: id, section: 'https://evil.example', scrollTop: 0 }))
  assert.throws(() => parseLayoutReturn({ jobId: id, subsection: 'bad', scrollTop: 0 }))
  const job = createAuditJob()
  job.property.addressLine1 = answered('123 Test St')
  job.property.city = answered('Trenton'); job.property.state = answered('nj')
  assert.equal(jobLayoutLabel(job), '123 Test St-Trenton-NJ')
  job.property.city = { state: 'unknown', reason: '' }
  assert.equal(jobLayoutLabel(job), '123 Test St-NJ')
})

test('copying an attic classifies the source ceilings, keeps their profiles, and supports undo', () => {
  let state = addFloor(initial())
  const types = ['standard', 'sloped', 'sloped-horizontal', 'cathedral', 'cathedral-horizontal', 'cape-cod']
  for (const [i, ceilingType] of types.entries()) {
    state = reducer(state, { type: 'UPSERT_ENTITY', entity: {
      ...rect, x: i * 10, id: 'room' + i, metadata: { ceilingType, standardHeightFt: 9, lowHeightFt: 7, highHeightFt: 13 }
    } })
  }
  const before = structuredClone(state.project)
  const next = reducer(state, { type: 'ADD_LEVEL', floorName: 'ATTIC', floorPreset: 'ATTIC', unconditioned: true,
    copyFromFloorId: state.project.activeFloorId })
  const attic = next.project.floors.find(f=>f.floorPreset==='ATTIC')
  assert.deepEqual(attic.entities.map(e => e.label), ['FLAT','SLOPE','SLOPE','VAULT','VAULT','VAULT'])
  assert.deepEqual(attic.entities.map(e => e.metadata.ceilingType), types)
  assert.ok(attic.entities.slice(1).every(e=>e.metadata.color==='YELLOW' && e.metadata.lowHeightFt===7 && e.metadata.highHeightFt===13))
  assert.equal(attic.unconditioned,true)
  assert.deepEqual(parseLayoutProject(next.project).floors.at(-1).entities,attic.entities)
  assert.deepEqual(reducer(next, {type:'UNDO'}).project,before)
})

test('equipment and condenser zone links share one undo step and preserve old labels', () => {
  let state = addFloor(initial())
  const floorId = state.project.activeFloorId
  const links = ['heater', 'condenser'].map((objectId, i) => {
    const entity = { ...rect, id: objectId, type: objectId, width: 2, height: 2, x: 4 + i * 5, y: 4, label: 'ZONE 3', metadata: { color: 'BLUE' } }
    state = reducer(state, { type: 'UPSERT_ENTITY', entity })
    return { objectId, floorId, zoneId: 'stable-zone' }
  })
  const before = state.project
  state = reducer(state, { type: 'SET_ZONE_LINKS', assignments: links })
  const saved = parseLayoutProject(JSON.parse(JSON.stringify(state.project)))
  const markers = saved.floors.find(floor => floor.id === floorId).entities
  assert.equal(markers.length, 2)
  for (const marker of markers) {
    assert.equal(marker.label, 'ZONE 3')
    assert.deepEqual(marker.metadata, { color: 'BLUE', hvacZoneId: 'stable-zone' })
  }
  assert.deepEqual(reducer(state, { type: 'UNDO' }).project, before)
})

test('stairs stay inside a room through move, resize, room deletion and undo', () => {
  let state = reducer(addFloor(initial()), { type: 'UPSERT_ENTITY', entity: rect })
  const stair = { ...rect, type: 'stairs', id: 'stair', width: 3, height: 8, x: 5, y: 6 }
  state = reducer(state, { type: 'UPSERT_ENTITY', entity: stair })
  assert.equal(reducer(state, { type: 'MOVE_ENTITY', entityId: 'stair', x: 1, y: 6 }), state)
  assert.equal(reducer(state, { type: 'UPSERT_ENTITY', entity: { ...stair, height: 13 } }), state)
  state = reducer(state, { type: 'MOVE_ENTITY', entityId: 'rect', x: 8, y: 4 })
  assert.equal(state.project.floors[0].entities.find(e => e.id === 'stair').x, 13)
  const deleted = reducer(state, { type: 'REMOVE_ENTITY', entityId: 'rect' })
  assert.equal(deleted.project.floors[0].entities.length, 0)
  assert.deepEqual(reducer(deleted, { type: 'UNDO' }).project, state.project)
})
