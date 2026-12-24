import assert from 'node:assert/strict'
import test from 'node:test'
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFRawStream, decodePDFRawStream } from 'pdf-lib'
import { createLayoutPdf } from '../src/layout-export/layoutPdf.ts'
import { calculateProjectDetailsReport } from '../src/utils/calculations.ts'

const pixel = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII='
function fixture(count) {
  const floors = Array.from({ length: count }, (_, i) => ({
    id: String(i), name: 'Floor ' + i, entities: [], wallPoints: [], wallSegments: [],
  }))
  const details = calculateProjectDetailsReport({ floors, orientation: 'NE', averageCeilingHeightFt: 8 })
  // Accessing any part of the orientation breakdown should fail this export.
  Object.defineProperty(details, 'openingsBySide', { get() { throw Error('Unexpected orientation breakdown') } })
  return {
    projectName: 'Test house', levels: floors.map(({name}) => ({name, pngDataUrl: pixel})),
    details, initial: 1, compass: pixel, printAll: false,
  }
}
const render = async options => PDFDocument.load(await createLayoutPdf(options))
const properties = PDFName.of('AcroForm')

// The unembedded test font uses WinAnsi strings. Confirm pagination retains every detail.
function labels(page) {
  const stream = page.node.Contents().lookup(0, PDFRawStream)
  const content = Buffer.from(decodePDFRawStream(stream).decode()).toString()
  return [...content.matchAll(/<([0-9A-F]+)> Tj/g)].map(m => Buffer.from(m[1], 'hex').toString('latin1'))
}

test('interactive sheets use one page and default to the selected preview floor', async () => {
  const options = fixture(4)
  const doc = await render(options)
  assert.equal(doc.getPageCount(), 1)
  const fields = doc.catalog.lookup(properties, PDFDict).lookup(PDFName.of('Fields'), PDFArray)
  // The opening floor is painted on the page, so it stays reachable even where a viewer cannot re-show a field.
  const values = fields.asArray().map((_, i) => fields.lookup(i, PDFDict))
  const named = prefix => values.filter(field => field.get(PDFName.of('T')).decodeText().startsWith(prefix))
  assert.deepEqual(named('Plan').map(field => [field.get(PDFName.of('T')).decodeText(), field.get(PDFName.of('F')).asNumber()]), [['Plan0', 6], ['Plan2', 6], ['Plan3', 6]])
  assert.ok(doc.getPage(0).node.Resources().lookup(PDFName.of('XObject'), PDFDict).keys().some(key => key.toString().startsWith('/OpeningFloor')))
  assert.equal(named('Tab').length, 4)
  // A viewer that stacks fields by position must not be able to put a plan over a tab.
  const box = field => field.lookup(PDFName.of('Rect'), PDFArray).asArray().map(n => n.asNumber())
  for (const plan of named('Plan')) for (const tab of named('Tab')) assert.ok(box(plan)[3] <= box(tab)[1])
  named('Mark').forEach((mark, i) => assert.deepEqual(box(mark), box(named('Tab')[i])))
  // Whatever was open before, each tab leaves exactly its own floor and highlight visible.
  const visible = new Set(named('Mark').filter(field => field.get(PDFName.of('F')).asNumber() === 4).map(field => field.get(PDFName.of('T')).decodeText()))
  assert.deepEqual([...visible], ['Mark' + options.initial])
  for (const chosen of [0, 1, 2, 3, 1, 3, 0, 2, 1]) {
    for (let action = named('Tab')[chosen].lookup(PDFName.of('A'), PDFDict); action; action = action.lookupMaybe(PDFName.of('Next'), PDFDict)) {
      assert.equal(action.get(PDFName.of('S')).toString(), '/Hide')
      const name = action.get(PDFName.of('T')).decodeText()
      if (action.get(PDFName.of('H')).asBoolean()) visible.delete(name)
      else visible.add(name)
    }
    assert.deepEqual([...visible].sort(), chosen === options.initial ? ['Mark' + chosen] : ['Mark' + chosen, 'Plan' + chosen])
  }
  const texts = labels(doc.getPage(0))
  for (const item of ['LAYOUT DETAILS','WINDOWS','DOORS','Overhangs (0)','Over unconditioned (0)','NE']) {
    assert.ok(texts.includes(item), item)
  }
})

test('print-all and one-floor sheets work without layers or actions', async () => {
  for (const count of [1, 4]) {
    const doc = await render({ ...fixture(count), printAll: count > 1 })
    assert.equal(doc.getPageCount(), count)
    assert.equal(doc.catalog.has(properties), false)
    for (const page of doc.getPages()) assert.equal(page.node.Annots()?.size() ?? 0, 0)
  }
})

test('a busy plan keeps one aligned drawing page and moves the complete breakdown to page two', async () => {
  const options = fixture(3)
  const rooms = Array.from({ length: 85 }, (_, i) => ({ name: 'Office ' + i, areaFt2: 50, conditioned: true }))
  options.details.floorBreakdown[0].rectangles = rooms
  const doc = await render(options)
  assert.equal(doc.getPageCount(), 2)
  assert.equal(doc.getPage(0).node.Annots().size(), 8)
  const summary = labels(doc.getPage(1))
  assert.deepEqual(summary.filter(label => label.startsWith('Office ')), rooms.map(room => room.name))
  assert.ok(summary.includes('Over unconditioned (0)'))
})
