import test from 'node:test'
import assert from 'node:assert/strict'
import { createAuditJob, ceilingSchema, wallSchema, insulationSchema } from '../src/domain/audit/model.ts'
import { answered } from '../src/domain/audit/fields.ts'
import { buildModel } from '../src/model3d/model.ts'
import { readConstruction } from '../src/model3d/construction.ts'
import { parseLayoutReturn } from '../src/layout/navigation.ts'

const exact = (value, unit) => answered({ kind: 'exact', value, unit })
const rect = (id, width, height, label = '') => ({
  type: 'rectangle', id, x: 0, y: 0, width, height, label, rotation: 0, metadata: { standardHeightFt: 8 },
})
const floor = (name, entities, unconditioned = false) => ({ id: name, name, unconditioned, entities, wallPoints: [], wallSegments: [] })
const house = {
  projectName: 'House', projectId: 'p', address: '', orientation: 'N', averageCeilingHeightFt: 8, activeFloorId: '1st floor', metadata: {},
  floors: [floor('1st floor', [rect('main', 30, 24)]), floor('ATTIC', [rect('loft', 30, 24, 'FLAT')], true)],
}
function ceiling(id, area, values = {}) {
  const record = ceilingSchema.create()
  record.id = id; record.type = answered('flat'); record.area = exact(area, 'sq_ft')
  if (values.size) record.framing.nominalSize = answered(values.size)
  if (values.spacing) record.framing.spacing = exact(values.spacing, 'in')
  if (values.type) record.framing.type = answered(values.type)
  if (values.material || values.thickness !== undefined) {
    const layer = insulationSchema.create()
    layer.id = `${id}-layer`
    if (values.material) layer.material = answered(values.material)
    if (values.thickness !== undefined) layer.thickness = exact(values.thickness, 'in')
    record.insulation.push(layer)
  }
  return record
}
const scene = (glb) => {
  const header = new Uint32Array(glb, 0, 5)
  const json = JSON.parse(new TextDecoder().decode(new Uint8Array(glb, 20, header[3])))
  return new Set(json.meshes.flatMap(mesh => mesh.primitives.map(p => `${mesh.name}|${json.materials[p.material].name}`)))
}

test('a home without envelope entries is framed as 2x6 at 24 inches with 6 inch pink batts and says so', () => {
  const plain = readConstruction(null)
  for (const place of Object.values(plain)) {
    assert.equal(place.depthIn, 5.5)
    assert.equal(place.spacingIn, 24)
    assert.deepEqual(place.insulation, { material: 'Batt', label: 'Fiberglass batt', thicknessIn: 6 })
    assert.deepEqual(place.recorded, { framing: false, insulation: false })
    assert.match(place.framingText, /^2×6 .*24 in on center \(assumed\)$/)
  }
  const { data, house: glb } = buildModel(house)
  assert.ok(data.warnings.some(text => text.includes('assumed')))
  assert.ok([...scene(glb)].some(name => name.endsWith('|Batt')))
})

test('recorded framing and insulation drive the attic and link back to that record', () => {
  const job = createAuditJob()
  job.envelope.ceilings.push(ceiling('small', 100, { size: 'two_by_four', material: 'fiberglass_batt', thickness: 3 }),
    ceiling('large', 620, { size: 'two_by_ten', spacing: 16, type: 'truss', material: 'cellulose', thickness: 14 }))
  const { flat, wall } = readConstruction(job)
  assert.deepEqual([flat.framing, flat.depthIn, flat.spacingIn, flat.insulation.material, flat.insulation.thicknessIn],
    ['joist', 9.25, 16, 'Cellulose', 14], 'A framing type saved earlier must not change the drawing')
  assert.equal(flat.framingText + flat.insulationText, '2×10 joists, 16 in on centerCellulose, 14 in')
  assert.equal(flat.note, 'Largest of 2 recorded areas shown')
  assert.equal(wall.recorded.framing, false)
  const { data, house: glb } = buildModel(house, readConstruction(job))
  const attic = data.assemblies.find(item => item.place === 'flat')
  assert.deepEqual(attic.link, { subsection: 'attics', path: '/envelope/ceilings/large' })
  assert.deepEqual(attic.layers, ['Attic'])
  assert.ok([...scene(glb)].some(name => name.endsWith('|Cellulose')))
})

test('partial, uninsulated and masonry entries keep what is known and label only the rest', () => {
  const job = createAuditJob()
  job.envelope.ceilings.push(ceiling('attic', 700, { spacing: 16, material: 'none' }))
  job.envelope.ceilings.push({ ...ceiling('slope', 50), type: answered('sloped') })
  assert.deepEqual(readConstruction(job).slope.recorded, { framing: false, insulation: false })
  const masonry = wallSchema.create()
  masonry.id = 'brick'; masonry.construction = answered('masonry')
  job.envelope.walls.push(masonry)
  const { flat, wall } = readConstruction(job)
  assert.equal(flat.framingText, '2×6 joists (assumed), 16 in on center')
  assert.deepEqual([flat.insulation, flat.insulationText, flat.recorded.insulation], [null, 'None', true])
  assert.deepEqual([wall.solid, wall.insulation, wall.framingText], [true, null, 'Masonry'])
  const names = [...scene(buildModel(house, readConstruction(job)).house)]
  assert.equal(names.some(name => name.endsWith('|Batt')), false)
})

test('construction never changes the thermal boundary or measured areas', () => {
  const job = createAuditJob()
  job.envelope.ceilings.push(ceiling('attic', 700, { size: 'two_by_twelve', spacing: 12, material: 'spray_foam', thickness: 11 }))
  const before = buildModel(house), after = buildModel(house, readConstruction(job))
  assert.deepEqual(new Uint8Array(after.thermal), new Uint8Array(before.thermal))
  for (const key of ['area', 'volume', 'flat', 'exposed', 'sections']) assert.deepEqual(after.data[key], before.data[key])
})

test('a 3D component can return only to a known Envelope page and record', () => {
  const target = { jobId: 'job-1', section: 'envelope', scrollTop: 0, envelope: { subsection: 'walls', path: '/envelope/walls/a' } }
  assert.deepEqual(parseLayoutReturn(target).envelope, target.envelope)
  for (const envelope of [{ subsection: 'nowhere', path: '' }, { subsection: 'walls', path: 'https://example.com' }])
    assert.throws(() => parseLayoutReturn({ ...target, envelope }))
  assert.throws(() => parseLayoutReturn({ ...target, section: 'job' }))
})
