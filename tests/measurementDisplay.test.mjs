import assert from 'node:assert/strict'
import test from 'node:test'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'vite'
import react from '@vitejs/plugin-react'
import { IDBFactory } from 'fake-indexeddb'
import { formatMeasurement, formatMeasurementDifference } from '../src/audit-shell/fields/measurementFormatting.ts'
import { formatNumericInput } from '../src/audit-shell/fields/fieldInput.ts'
import { createAuditJob } from '../src/domain/audit/model.ts'
import { answered } from '../src/domain/audit/fields.ts'
import { IndexedDbAuditRepository } from '../src/repositories/IndexedDbAuditRepository.ts'
import { JobSession } from '../src/audit-shell/job-info/JobSession.ts'
import { fieldById, cellFrom } from '../src/audit-shell/job-info/fields.ts'
import { extractMapMeasurements } from '../src/measurements/MapDataAdapter.ts'

let server, AuditFieldInput, DerivedBuildingField, ConditionedArea, BuildingInformation, LayoutSourceNote
test.before(async () => {
  server = await createServer({ configFile: false, plugins: [react()], server: { middlewareMode: true, hmr: false, watch: null } })
  ;({ AuditFieldInput } = await server.ssrLoadModule('/src/audit-shell/fields/AuditFieldInput.tsx'))
  ;({ DerivedBuildingField } = await server.ssrLoadModule('/src/audit-shell/building/DerivedBuildingField.tsx'))
  ;({ ConditionedArea } = await server.ssrLoadModule('/src/audit-shell/building/ConditionedArea.tsx'))
  ;({ BuildingInformation } = await server.ssrLoadModule('/src/audit-shell/building/BuildingInformation.tsx'))
  ;({ LayoutSourceNote } = await server.ssrLoadModule('/src/audit-shell/fields/LayoutSourceNote.tsx'))
})
test.after(async () => { await server?.close() })
const render = (component, props) => renderToStaticMarkup(createElement(component, props))
const cell = input => ({ state: 'answered', input, reason: '' })
async function setup(t, job = createAuditJob()) {
  const repository = new IndexedDbAuditRepository({ indexedDB: new IDBFactory(), databaseName: `audit-app-audit-records-test-display-${crypto.randomUUID()}` })
  await repository.create(job)
  const session = new JobSession(job.id, repository, () => {}, () => {})
  await session.load()
  t.after(() => { session.pause(); repository.close() })
  return { session, repository }
}
function mapFor(job) {
  return extractMapMeasurements({
    schemaVersion: 1, id: 'display-layout', jobId: job.id, revision: 17,
    createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z',
    project: { projectId: 'display-project', projectName: 'Synthetic display', address: '', orientation: 'S',
      averageCeilingHeightFt: 8, activeFloorId: 'first', metadata: {},
      floors: [{ id: 'first', name: 'FIRST FLOOR', floorPreset: 'FIRST_FLOOR', unconditioned: false,
        wallPoints: [], wallSegments: [], entities: [{ id: 'room', type: 'rectangle', x: 0, y: 0, width: 10, height: 10,
          rotation: 0, label: '', metadata: { ceilingType: 'standard', standardHeightFt: 8.20278833967 } }] }] },
  })
}

test('shared measurement formatting applies precision, grouping, and no trailing zeros', () => {
  for (const [kind, value, expected] of [
    ['area', 1578.49, '1,578'], ['area', 1578.5, '1,579'], ['area', 0, '0'],
    ['height', 8.20278833967, '8.2'], ['length', 42.99999, '43'],
    ['percentage', 100 / 3, '33.3'], ['percentage', 100, '100'],
    ['capacity', 123456.78, '123,457'], ['temperature', -12.56, '-12.6'],
    ['temperature', -0.02, '0'], ['rValue', 19.05, '19.1'],
  ]) assert.equal(formatMeasurement(value, kind), expected)
  assert.throws(() => formatMeasurement(Infinity, 'area'), RangeError)
  assert.throws(() => formatMeasurement(NaN, 'height'), RangeError)
})

test('display-only differences suppress subprecision and floating-point noise', () => {
  assert.equal(formatMeasurementDifference(0.1 + 0.2 - 0.3, 'height'), null)
  assert.equal(formatMeasurementDifference(0.5, 'area'), null)
  assert.equal(formatMeasurementDifference(Math.abs(8.25 - 8.2), 'height'), null)
  assert.equal(formatMeasurementDifference(0.051, 'height'), '0.1')
  assert.equal(formatMeasurementDifference(20.20278833967, 'area'), '20')
  assert.equal(formatNumericInput('8.20278833967 to 9.9999', 'height'), '8.2 to 10')
  assert.equal(formatNumericInput('', 'area'), '')
  assert.equal(formatNumericInput('invalid', 'area'), 'invalid')
  assert.throws(() => formatMeasurementDifference(-1, 'area'), RangeError)
})

test('presentation and unrelated saves preserve full manual precision in IndexedDB', async t => {
  const { session, repository } = await setup(t)
  session.edit('/building/conditionedArea', cell('1578.123456789'))
  session.edit('/building/averageWallHeight', cell('8.20278833967'))
  await session.save()
  const saved = await repository.get(session.id)
  const props = { access: { editable: true }, onChange() {}, onFocus() {}, onBlur() {}, onCustomMode() {} }
  for (const [id, expected] of [['/building/conditionedArea', '1578'], ['/building/averageWallHeight', '8.2']]) {
    const field = fieldById(id)
    const input = cellFrom(field.get(saved), field), original = structuredClone(input)
    const html = render(AuditFieldInput, { ...props, field, cell: input })
    assert.match(html, new RegExp(`value="${expected}"`))
    assert.doesNotMatch(html, /8\.20278833967|1578\.123456789/)
    assert.deepEqual(input, original)
  }
  session.edit('/building/yearBuilt', cell('1976')); await session.save()
  const restored = await repository.get(session.id)
  assert.equal(restored.building.conditionedArea.value.value, 1578.123456789)
  assert.equal(restored.building.averageWallHeight.value.value, 8.20278833967)
})

test('source notes are compact, informational, and retain an accessible reset', () => {
  const html = render(LayoutSourceNote, { value: '1,578', unit: 'sq ft', format: 'area', difference: 20.2, onReset() {} })
  assert.match(html, /data-severity="information"/)
  assert.match(html, /Manual value differs by 20 sq ft/)
  assert.match(html, /Use Layout Value/)
  assert.doesNotMatch(html, /<details|Revision|role="alert"/)
  assert.doesNotMatch(render(LayoutSourceNote, { value: '1,578', unit: 'sq ft', format: 'area', difference: 0.1 }), /differs|data-severity/)
})

test('ceiling suggestion stays neutral beside manual wall height and provenance stays internal', async t => {
  const job = createAuditJob()
  job.building.averageWallHeight = answered({ kind: 'exact', value: 8, unit: 'ft' })
  const { session } = await setup(t, job), map = mapFor(job), original = structuredClone(map)
  const html = render(DerivedBuildingField, { field: fieldById('/building/averageWallHeight'), session,
    snapshot: session.getSnapshot(), draft: job, layout: { status: 'ready', map } })
  assert.match(html, /Home Layout average ceiling height/)
  assert.match(html, /data-layout-value="[^"]*">8\.2/)
  assert.doesNotMatch(html, /differs|Revision 17|home-layout-conditioned|8\.20278833967/)
  assert.match(html, /Use Layout Value/)
  assert.deepEqual(map, original)
  assert.equal(map.source.layoutRevision, 17)
  assert.ok(Math.abs(map.building.values.averageWallHeight.value - 8.20278833967) < 1e-12)
})

test('conditioned area hides immaterial differences without removing manual observations', async t => {
  const job = createAuditJob()
  job.building.conditionedArea = answered({ kind: 'exact', value: 100.123456, unit: 'sq_ft' })
  const { session } = await setup(t, job)
  const html = render(ConditionedArea, { field: fieldById('/building/conditionedArea'), session,
    snapshot: session.getSnapshot(), draft: job, layout: { status: 'ready', map: mapFor(job) }, refresh: async () => {} })
  assert.match(html, /value="100"/)
  assert.doesNotMatch(html, /differs|Revision|audit-layout-revision/)
  assert.match(html, /Use Layout Value/)
  assert.equal(session.getSnapshot().base.building.conditionedArea.value.value, 100.123456)
})

test('foundation display formats the raw sum once rather than summing rounded shares', async t => {
  const job = createAuditJob()
  for (const key of ['basement', 'crawlspace', 'slab']) job.building.foundation[key] = answered(33.249)
  const { session, repository } = await setup(t, job)
  session.selectBuildingSection('foundation')
  const html = render(BuildingInformation, { session, repository, snapshot: session.getSnapshot() })
  assert.match(html, /data-foundation-total="[^"]*">99\.7/)
  assert.match(html, /0\.3% remaining/)
  assert.equal((await repository.get(job.id)).building.foundation.basement.value, 33.249)
})

test('ordinary fields omit action menus; technical states and read-only formatting remain available', () => {
  const props = { cell: cell('1990'), access: { editable: true }, onChange() {}, onFocus() {}, onBlur() {}, onCustomMode() {} }
  for (const id of ['/building/yearBuilt', '/building/solar/installedYear', '/building/foundation/otherDescription']) {
    const html = render(AuditFieldInput, { ...props, field: fieldById(id) })
    assert.doesNotMatch(html, /audit-observation-menu/)
  }
  const year = render(AuditFieldInput, { ...props, field: fieldById('/building/yearBuilt') })
  assert.equal((year.match(/<button/g) ?? []).length, 1)
  for (const id of ['/building/houseWidth', '/building/foundation/basement', '/building/includesBasement']) {
    const html = render(AuditFieldInput, { ...props, field: fieldById(id), cell: { state: 'not_observed', input: '', reason: 'Inaccessible' } })
    assert.match(html, /data-observation="unknown"/)
    assert.match(html, /data-observation="not_observed"/)
    assert.match(html, /data-observation="not_applicable"/)
    assert.match(html, /Inaccessible/)
  }
  const managed = render(AuditFieldInput, { ...props, field: fieldById('/building/averageWallHeight'),
    access: { editable: false }, cell: cell('8.20278833967') })
  assert.match(managed, />8\.2<\/textarea>/)
  assert.doesNotMatch(managed, /<button|8\.20278833967/)
})
