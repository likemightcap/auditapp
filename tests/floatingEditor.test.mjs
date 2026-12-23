import test from 'node:test'
import assert from 'node:assert/strict'
import { placeFloatingEditor } from '../src/map-labels/floatingEditor.ts'

const editor = { width: 560, height: 90 }, stage = { width: 850, height: 690 }
const at = (x, y, size = 60) => ({ minX: x - size / 2, maxX: x + size / 2, minY: y - size / 2, maxY: y + size / 2 })
const covers = (place, anchor) => place.left < anchor.maxX && place.left + editor.width > anchor.minX &&
  place.top < anchor.maxY && place.top + editor.height > anchor.minY

test('the object editor sits beside its object and stays inside the canvas everywhere on it', () => {
  for (let x = 5; x < stage.width; x += 42) for (let y = 5; y < stage.height - 90; y += 42) {
    const anchor = at(x, y), place = placeFloatingEditor(anchor, editor, stage)
    assert.ok(place.left >= 10 && place.left + editor.width <= stage.width - 10, `${x},${y} horizontal`)
    assert.ok(place.top >= 10 && place.top + editor.height <= stage.height - 78, `${x},${y} clear of the floor selector`)
    assert.equal(covers(place, anchor), false, `${x},${y} covered`)
  }
})

test('the object editor keeps its side while the object changes size and drops to an edge when the object fills the view', () => {
  assert.equal(placeFloatingEditor(at(400, 300), editor, stage).side, 'above')
  assert.equal(placeFloatingEditor(at(400, 300, 80), editor, stage, 'below').side, 'below')
  assert.equal(placeFloatingEditor(at(400, 300, 1200), editor, stage).side, 'edge')
})
