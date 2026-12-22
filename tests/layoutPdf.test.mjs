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
const properties = PDFName.of('OCProperties')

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
  const layers = doc.catalog.lookup(properties, PDFDict)
  const refs = layers.lookup(PDFName.of('OCGs'), PDFArray)
  const config = layers.lookup(PDFName.of('D'), PDFDict)
  assert.deepEqual(config.lookup(PDFName.of('ON'), PDFArray).asArray(), [refs.get(options.initial)])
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
  assert.equal(doc.getPage(0).node.Annots().size(), 3)
  const summary = labels(doc.getPage(1))
  assert.deepEqual(summary.filter(label => label.startsWith('Office ')), rooms.map(room => room.name))
  assert.ok(summary.includes('Over unconditioned (0)'))
})
