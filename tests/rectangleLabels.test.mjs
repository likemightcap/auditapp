import assert from 'node:assert/strict'
import test from 'node:test'
import { dimensionsLabel, planRectangleLabels, placeOutsideLabels, MIN_AREA_FONT } from '../src/map-labels/rectangleLabels.ts'

const input = (width, height, extra = {}) => ({ width, height, laneMaxX: width, areaText: `${width * height} FT²`,
  dimensionsText: dimensionsLabel(width, height), name: '', areaFont: 0.72, nameFont: 1.05, nameY: Math.max(1.2, height * 0.36), ...extra })

test('dimension label formats whole and fractional feet', () => {
  assert.equal(dimensionsLabel(20, 50), 'W:20 x H:50')
  assert.equal(dimensionsLabel(-15.25, 4), 'W:15.3 x H:4')
})
test('large rectangles keep full-size labels in order: area, dimensions, name', () => {
  const plan = planRectangleLabels(input(20, 30, { name: 'LIVING' }))
  assert.equal(plan.mode, 'inside')
  assert.equal(plan.areaFont, 0.72)
  assert.ok(plan.dimensionsFont < plan.areaFont)
  assert.ok(plan.areaY < plan.dimensionsY && plan.dimensionsY < plan.nameY)
})
test('small rectangles shrink instead of hiding, and tiny ones move outside', () => {
  const small = planRectangleLabels(input(3, 3))
  assert.equal(small.mode, 'inside')
  assert.ok(small.areaFont < 0.72 && small.areaFont >= MIN_AREA_FONT)
  assert.ok(small.dimensionsY + small.dimensionsFont / 2 <= 3)
  assert.equal(planRectangleLabels(input(10, 2)).mode, 'inside')
  assert.equal(planRectangleLabels(input(2, 2)).mode, 'outside')
  assert.equal(planRectangleLabels(input(40, 1)).mode, 'outside')
})
test('outside labels sit beyond the structure, do not overlap and point at their rectangle', () => {
  const structure = { minX: 0, minY: 0, maxX: 40, maxY: 30 }
  const labels = placeOutsideLabels([
    { id: 'a', x: 18, y: 0, width: 2, height: 2, areaText: '4 FT²', dimensionsText: 'W:2 x H:2', name: '' },
    { id: 'b', x: 20, y: 0, width: 2, height: 2, areaText: '4 FT²', dimensionsText: 'W:2 x H:2', name: 'CLOSET' },
    { id: 'c', x: 19, y: 28, width: 2, height: 2, areaText: '4 FT²', dimensionsText: 'W:2 x H:2', name: '' },
  ], structure)
  const [a, b, c] = labels
  assert.ok(a.box.y + a.box.height < 0 && b.box.y + b.box.height < 0)
  assert.ok(c.box.y > 30)
  const hit = (p, q) => p.x < q.x + q.width && p.x + p.width > q.x && p.y < q.y + q.height && p.y + p.height > q.y
  assert.ok(!hit(a.box, b.box))
  assert.deepEqual([a.leader.y2, c.leader.y2], [0, 30])
  assert.ok(a.leader.x2 >= 18 && a.leader.x2 <= 20)
  assert.equal(b.lines[0].text, 'CLOSET')
})

test('outside boxes move clear of linear-feet lines and other drawn elements, and of each other', () => {
  const structure = { minX: 0, minY: 0, maxX: 40, maxY: 30 }
  const rect = { id: 'a', x: 18, y: 0, width: 2, height: 2, areaText: '4 FT²', dimensionsText: 'W:2 x H:2', name: '' }
  // A dimension line and its label occupy the band where the box would normally sit.
  const obstacles = [{ x: 10, y: -3.4, width: 20, height: 0.3 }, { x: 18, y: -4.6, width: 3, height: 1.2 }]
  const [label] = placeOutsideLabels([rect], structure, obstacles)
  const hit = (a, b) => a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y
  assert.ok(obstacles.every(item => !hit(label.box, item)))
  assert.ok(label.box.y + label.box.height < 0 || label.box.y > 30 || label.box.x + label.box.width < 0 || label.box.x > 40)
  const [first, second] = placeOutsideLabels([rect, { ...rect, id: 'b' }], structure, obstacles)
  assert.ok(!hit(first.box, second.box))
})

test('a box stays on the edge its rectangle is on and steps outside the linear-feet lines instead of travelling', () => {
  const structure = { minX: 0, minY: 0, maxX: 60, maxY: 40 }
  // A sliver on the left edge, 2 ft below the top, with staggered vertical measurement lines out to x=-12.
  const rect = { id: 'a', x: 0, y: 2, width: 2, height: 14, areaText: '28 FT²', dimensionsText: 'W:2 x H:14', name: '' }
  const lines = [-4.5, -6.3, -8.1, -9.9, -11.7].map(x => ({ x, y: -20, width: 0.3, height: 80 }))
  const [label] = placeOutsideLabels([rect], structure, lines)
  assert.ok(label.box.x + label.box.width < -12, 'beyond the outermost line on the left edge')
  assert.ok(label.box.x > -20)
  assert.ok(Math.abs(label.box.y + label.box.height / 2 - 9) < 4, 'beside the rectangle, not across the map')
  assert.ok(label.leader.x2 === 0 && label.leader.y2 >= 2 && label.leader.y2 <= 16)
})

test('overhang area labels stay clear of the rectangle labels, using the nearest free spot in their region', async () => {
  const { placeOverflowLabel, textBox } = await import('../src/map-labels/rectangleLabels.ts')
  const cells = []
  for (let x = 0; x < 10; x++) for (let y = 0; y < 3; y++) cells.push({ x, y, width: 1, height: 1 })
  const stack = [textBox('24 FT²', 0.7, 5, 0.9), textBox('W:10 x H:3', 0.56, 5, 1.7, 0.6)]
  const hit = (a, b) => a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y
  const clear = placeOverflowLabel({ cells, center: { x: 5, y: 1.5 }, text: '24 FT²', fontSize: 0.6, avoid: [] })
  assert.deepEqual([clear.x, clear.y], [5, 1.5])
  const moved = placeOverflowLabel({ cells, center: { x: 5, y: 1.5 }, text: '24 FT²', fontSize: 0.6, avoid: stack })
  assert.ok(moved && stack.every(box => !hit(textBox('24 FT²', moved.fontSize, moved.x, moved.y, 0.66), box)))
  assert.ok(moved.x >= 0 && moved.x <= 10 && moved.y >= 0 && moved.y <= 3)
  const cramped = cells.filter(cell => cell.y === 0)
  assert.equal(placeOverflowLabel({ cells: cramped, center: { x: 5, y: 0.5 }, text: '24 FT²', fontSize: 0.6,
    avoid: [{ x: 0, y: -1, width: 10, height: 3 }] }), null)
})

test('labels on small shapes shift toward the middle instead of crowding the top edge', () => {
  const plan = planRectangleLabels(input(10, 3))
  assert.equal(plan.mode, 'inside')
  const top = plan.areaY - plan.areaFont * 0.55
  const bottom = plan.dimensionsY + plan.dimensionsFont * 0.55
  assert.ok(top >= 0.5, `top margin ${top}`)
  assert.ok(3 - bottom >= 0.1)
  assert.ok(Math.abs(top - (3 - bottom)) < 0.6, 'roughly centred')
  // A ceiling box below limits how far the labels can move down.
  const limited = planRectangleLabels(input(10, 3, { centerLimit: 1.9 }))
  assert.ok(limited.dimensionsY + limited.dimensionsFont * 0.55 <= 1.9 + 1e-6 || limited.dimensionsY <= plan.dimensionsY)
})
