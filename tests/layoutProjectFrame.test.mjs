import assert from 'node:assert/strict'
import test from 'node:test'
import { fitProjectFrame, floorViewport } from '../src/layout-export/projectFrame.ts'

test('shared framing combines opposing extents and retains offset and size differences', () => {
  const main = { x: -30, y: 0, width: 80, height: 25 }
  const upper = { x: 8, y: -40, width: 21, height: 49 }
  const addition = { x: 0, y: 100, width: 4, height: 5 }
  const frame = fitProjectFrame([main, upper, addition])
  assert.equal(frame.zoom, (floorViewport.height - 48) / (105 - (-40) + 4))
  assert.equal(frame.x + frame.zoom * 10, floorViewport.width / 2)
  assert.equal(frame.y + frame.zoom * 32.5, floorViewport.height / 2)
  assert.deepEqual(fitProjectFrame([addition, upper, main]), frame)
  assert.deepEqual(fitProjectFrame([main, upper, addition, main]), frame)
  assert.notDeepEqual(fitProjectFrame([main, upper]), frame)
})

test('blank projects have a stable frame and partial drawings do not inject an origin', () => {
  assert.deepEqual(fitProjectFrame([]), { x: 500, y: 375, zoom: 20 })
  assert.deepEqual(fitProjectFrame([{ x: 90, y: -20, width: 0, height: 5 }]), {
    x: 500 - 90 * 40, y: 375 + 17.5 * 40, zoom: 40,
  })
})
