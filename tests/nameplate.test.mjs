import test from 'node:test'
import assert from 'node:assert/strict'
import { parseNameplate, mergeReadings, decodeSerialYear } from '../src/domain/nameplate/parse.ts'
import { applyNameplate, confirmedValue, nameplateFields } from '../src/audit-shell/mechanical/nameplate/applyNameplate.ts'
import { flattenLight } from '../src/audit-shell/mechanical/nameplate/enhance.ts'
import { hvacSchema, waterHeaterSchema } from '../src/domain/audit/model.ts'
import { answered } from '../src/domain/audit/fields.ts'

const read = (...lines) => Object.fromEntries(parseNameplate(lines.map(text => ({ text, confidence: 92 })), 2026)
  .map(item => [item.key, item.source === 'derived' ? [item.value, 'derived'] : item.value]))

test('a furnace label gives only what is printed, plus a marked serial-number date', () => {
  assert.deepEqual(read('CARRIER CORPORATION', 'MODEL NO. 58STA090-14116', 'SERIAL NO: 2307A45821', 'FOR USE WITH NATURAL GAS',
    'INPUT BTU/HR 88,000', 'MIN INPUT BTU/HR 57,000', 'OUTPUT CAPACITY BTU/HR 71 000', 'A.F.U.E. 80.0', 'VOLTS 115 PH 1 HZ 60'), {
    manufacturer: 'Carrier', model: '58STA090-14116', serialNumber: '2307A45821', manufacturedYear: [2007, 'derived'],
    fuel: 'natural_gas', inputCapacity: 88000, outputCapacity: 71000, afue: 80,
  })
})

test('labels above their values, side by side and in table columns are matched by position', () => {
  assert.deepEqual(read('MODEL NUMBER SERIAL NUMBER', 'GCR-40-400 1205T471235'), { model: 'GCR-40-400', serialNumber: '1205T471235' })
  const cell = (text, x0, y0, x1) => ({ text, confidence: 90, box: { x0, y0, x1, y1: y0 + 30 } })
  const readings = parseNameplate([cell('MODEL NUMBER', 0, 0, 220), cell('SERIAL NUMBER', 400, 0, 640), cell('GCR-40-400', 0, 45, 190), cell('1205T471235', 400, 45, 620)], 2026)
  assert.deepEqual(readings.map(item => [item.key, item.value]), [['model', 'GCR-40-400'], ['serialNumber', '1205T471235']])
})

test('efficiency versions, tank size and a dual-fuel line are not confused', () => {
  assert.deepEqual(read('SEER2 15.2 EER2 11.7 HSPF2 7.8'), { seer2: 15.2, eer2: 11.7, hspf2: 7.8 })
  assert.deepEqual(read('SEER 16 HSPF 9.0'), { seer: 16, hspf: 9 })
  assert.deepEqual(read('NATURAL GAS / PROPANE (LP) CONVERTIBLE'), {})
  assert.deepEqual(read('CAPACITY U.S. GALLONS 50', 'UNIFORM ENERGY FACTOR 0.64', 'MFG DATE 05/2012'), { manufacturedYear: 2012, tankCapacity: 50, uef: 0.64 })
})

test('capacity follows its printed unit and never takes watts, volts or recovery for something else', () => {
  const input = (...lines) => parseNameplate(lines.map(text => ({ text, confidence: 92 })), 2026).find(item => item.key === 'inputCapacity')
  assert.deepEqual([input('TOTAL INPUT 5500 WATTS')].map(item => [item.value, item.source, item.note]), [[18770, 'derived', 'Converted from 5500 W']])
  assert.equal(input('INPUT 4.5 KW').value, 15350)
  assert.equal(input('INPUT 208 230 VOLTS'), undefined)
  assert.equal(input('INPUT BTU/HR 88,000').note, undefined)
  assert.match(input('INPUT 88,000').note, /No unit/)
  assert.equal(read('RECOVERY 41.4 GAL/HR', 'CAP. U.S. GALS. 40').tankCapacity, 40)
  assert.equal(read('RECOVERY RATING 41 GALLONS PER HOUR').tankCapacity, undefined)
})

test('unreadable or implausible text stays missing', () => {
  assert.deepEqual(read('MODEL NO.', 'VOLTS PHASE', 'SEER 160', 'AFUE 9', 'MFG DATE 2031', '~~ || __'), {})
  assert.equal(decodeSerialYear('Carrier', '9907A45821', 2026), null)
  assert.equal(decodeSerialYear('Trane', '2307A45821', 2026), null)
})

test('two passes that disagree lower the confidence and show the other reading', () => {
  const pass = value => [{ key: 'model', value, source: 'read', confidence: 90, evidence: value }]
  assert.equal(mergeReadings([pass('AB120'), pass('AB120')])[0].confidence, 96)
  const [split] = mergeReadings([pass('AB120'), [{ ...pass('A8120')[0], confidence: 70 }]])
  assert.deepEqual([split.value, split.confidence, split.note], ['AB120', 65, 'Also read as A8120'])
})

test('only confirmed values are written, to the chosen unit, and recorded entries are reported first', () => {
  const system = hvacSchema.create()
  system.type = answered('furnace_ac'); system.category = answered('heating_cooling')
  system.heating.identity.model = answered('VERIFIED-1'); system.cooling.identity.serialNumber = { state: 'not_observed', reason: '' }
  const cooling = { kind: 'hvac', record: system, target: 'cooling' }
  const fields = nameplateFields(cooling)
  assert.equal(fields.some(item => item.key === 'afue'), false)
  assert.equal(fields.find(item => item.key === 'serialNumber').recorded, 'Not observed')
  assert.equal(nameplateFields({ ...cooling, target: 'heating' }).find(item => item.key === 'model').recorded, 'VERIFIED-1')
  const before = structuredClone(system.heating)
  applyNameplate(cooling, new Map([['model', 'GSX140361'], ['coolingCapacity', 36000], ['manufacturedYear', new Date().getFullYear() - 9]]))
  assert.equal(system.cooling.identity.model.value, 'GSX140361')
  assert.deepEqual(system.cooling.capacity.value, { kind: 'exact', value: 36000, unit: 'btu_per_hour' })
  assert.equal(system.cooling.identity.approximateAgeYears.value, 9)
  assert.equal(system.cooling.identity.modelYear.state, 'unanswered')
  assert.deepEqual(system.heating, before)
})

test('corrected values are checked before they can be applied', () => {
  const heater = waterHeaterSchema.create()
  heater.type = answered('heat_pump')
  const field = key => nameplateFields({ kind: 'water', record: heater }).find(item => item.key === key)
  assert.equal(confirmedValue(field('fuel'), 'natural_gas'), null)
  assert.equal(confirmedValue(field('fuel'), 'electricity'), 'electricity')
  assert.equal(confirmedValue(field('tankCapacity'), '5o'), null)
  assert.equal(confirmedValue(field('inputCapacity'), '40,000'), 40000)
  assert.equal(confirmedValue(field('model'), '  '), null)
})

test('uneven light is removed so faint text keeps the same contrast across a label', () => {
  const width = 240, height = 60, data = new Uint8ClampedArray(width * height * 4)
  const ink = (x, y) => x % 12 < 2 && y > 20 && y < 40
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const light = 60 + 170 * x / width
    data.fill(ink(x, y) ? light * 0.7 : light, (y * width + x) * 4, (y * width + x) * 4 + 3)
  }
  const out = flattenLight(data, width, height)
  const at = x => out[(30 * width + x) * 4]
  for (const start of [24, 120, 204]) assert.ok(at(start + 6) - at(start) > 120, `contrast at ${start}`)
})
