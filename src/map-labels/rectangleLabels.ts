// Layout of the square-foot, width x height and name labels drawn for a map rectangle (units are feet).
export const MIN_AREA_FONT = 0.34
const DIMENSIONS_FONT_RATIO = 0.8
const PADDING = 0.6
// Labels this close to the top edge are nudged toward the middle of a small shape.
const EDGE_COMFORT = 0.85

export interface RectangleLabelInput {
  width: number
  height: number
  // Right edge of the area labels can use; smaller than width when a ceiling box shares the row.
  laneMaxX: number
  areaText: string
  dimensionsText: string
  name: string
  areaFont: number
  nameFont: number
  // Preferred centre line of the name label.
  nameY: number
  // Lowest y the label stack may reach when it is nudged toward the middle (above a ceiling box, say).
  centerLimit?: number
}
export type RectangleLabelPlan =
  | { mode: 'inside'; areaFont: number; dimensionsFont: number; nameFont: number; areaY: number; dimensionsY: number; nameY: number }
  | { mode: 'outside' }

export const dimensionsLabel = (width: number, height: number) => {
  const feet = (value: number) => String(Number.isInteger(value) ? value : Number(value.toFixed(1)))
  return `W:${feet(Math.abs(width))} x H:${feet(Math.abs(height))}`
}

// Shrinks the labels to fit the rectangle; below the smallest readable size they move outside.
export function planRectangleLabels(input: RectangleLabelInput): RectangleLabelPlan {
  const { height, areaText, dimensionsText, name } = input
  const available = Math.max(0.2, input.laneMaxX - PADDING)
  for (let scale = 1; input.areaFont * scale >= MIN_AREA_FONT; scale -= 0.04) {
    const area = input.areaFont * scale
    const dimensions = area * DIMENSIONS_FONT_RATIO
    const nameFont = input.nameFont * scale
    if (Math.max(areaText.length * area * 0.62, dimensionsText.length * dimensions * 0.6) > available) continue
    const nameToDimensions = dimensions * 0.55 + nameFont * 0.55 + 0.16
    const dimensionsToArea = area * 0.55 + dimensions * 0.55 + 0.12
    let nameY = input.nameY
    let dimensionsY = nameY - nameToDimensions
    let areaY = dimensionsY - dimensionsToArea
    const top = 0.1 + area * 0.55
    if (areaY < top) {
      const shift = top - areaY
      nameY += shift; dimensionsY += shift; areaY += shift
    }
    const bottom = (name ? nameY + nameFont * 0.55 : dimensionsY + dimensions * 0.55) + 0.1
    if (bottom > height) {
      const shift = bottom - height
      nameY -= shift; dimensionsY -= shift; areaY -= shift
    }
    if (areaY < top - 1e-6) continue
    // Small shapes: when the stack crowds the top edge, shift it toward the middle (never past the limit).
    const stackTop = areaY - area * 0.55
    const stackBottom = (name ? nameY + nameFont * 0.55 : dimensionsY + dimensions * 0.55)
    if (stackTop < EDGE_COMFORT) {
      const centered = (height - (stackBottom - stackTop)) / 2 - stackTop
      const room = (input.centerLimit ?? height - 0.1) - stackBottom
      const shift = Math.max(0, Math.min(EDGE_COMFORT - stackTop, centered, room))
      nameY += shift; dimensionsY += shift; areaY += shift
    }
    return { mode: 'inside', areaFont: area, dimensionsFont: dimensions, nameFont, areaY, dimensionsY, nameY }
  }
  return { mode: 'outside' }
}

export interface OutsideLabelRect {
  id: string
  x: number
  y: number
  width: number
  height: number
  areaText: string
  dimensionsText: string
  name: string
}
export interface OutsideLabel {
  id: string
  box: { x: number; y: number; width: number; height: number }
  lines: { text: string; y: number; font: number; weight: number }[]
  leader: { x1: number; y1: number; x2: number; y2: number }
}

const OUTSIDE_AREA_FONT = 0.62
const OUTSIDE_GAP = 1
const textWidth = (text: string, font: number, factor: number) => text.length * font * factor

export interface LabelObstacle { x: number; y: number; width: number; height: number }
type Side = 'top' | 'bottom' | 'left' | 'right'
const CLEARANCE = 0.45
const STEP = 0.5
const MAX_DISTANCE = 16
const NEAR_SLIDE = 6
const MAX_SLIDE = 24
// Sliding along the edge costs more than moving outward, so a blocked box steps out past the lines, not along them.
const SLIDE_COST = 3

const overlaps = (a: LabelObstacle, b: LabelObstacle, margin: number) =>
  a.x < b.x + b.width + margin && a.x + a.width + margin > b.x && a.y < b.y + b.height + margin && a.y + a.height + margin > b.y

// Boxes for rectangles too small for their labels, placed on the outside of the whole structure with a
// leader line back to the rectangle. A box never overlaps drawn elements (`obstacles`) or another box;
// only its leader line may cross them. Boxes move outward, then sideways, until they find clear space.
export function placeOutsideLabels(rects: readonly OutsideLabelRect[],
  structure: { minX: number; minY: number; maxX: number; maxY: number },
  obstacles: readonly LabelObstacle[] = []): OutsideLabel[] {
  const dimensionsFont = OUTSIDE_AREA_FONT * DIMENSIONS_FONT_RATIO
  const items = rects.map(rect => {
    const w = Math.max(textWidth(rect.areaText, OUTSIDE_AREA_FONT, 0.64), textWidth(rect.dimensionsText, dimensionsFont, 0.6),
      rect.name ? textWidth(rect.name, OUTSIDE_AREA_FONT, 0.66) : 0) + 1
    const h = (rect.name ? 0.95 : 0) + 0.95 + 0.8 + 0.4
    const costs: Record<Side, number> = {
      top: rect.y - structure.minY,
      bottom: structure.maxY - (rect.y + rect.height),
      left: rect.x - structure.minX,
      right: structure.maxX - (rect.x + rect.width),
    }
    const order: Side[] = ['top', 'bottom', 'left', 'right']
    const sides = order.sort((a, b) => costs[a] - costs[b])
    return { rect, w, h, sides, order: costs[sides[0]] }
  }).sort((a, b) => a.order - b.order)
  const taken: LabelObstacle[] = []
  const result: OutsideLabel[] = []
  for (const item of items) {
    const { rect, w, h } = item
    let box: LabelObstacle | null = null
    let side: Side = item.sides[0]
    // The edge the rectangle sits on comes first. On it, the cheapest clear spot wins: close to the
    // rectangle and as near the structure as the linear-feet lines allow. Other edges are a last resort.
    search: for (const candidate of item.sides) {
      const horizontal = candidate === 'top' || candidate === 'bottom'
      const center = horizontal ? rect.x + rect.width / 2 : rect.y + rect.height / 2
      for (const slideLimit of [NEAR_SLIDE, MAX_SLIDE]) {
        let best: { box: LabelObstacle; cost: number } | null = null
        for (let distance = OUTSIDE_GAP; distance <= OUTSIDE_GAP + MAX_DISTANCE; distance += STEP) {
          for (let slide = 0; slide <= slideLimit; slide += STEP) {
            for (const sign of slide === 0 ? [1] : [1, -1]) {
              const cost = distance + slide * SLIDE_COST
              if (best && cost >= best.cost) continue
              const along = center + sign * slide
              const trial: LabelObstacle = horizontal
                ? { x: along - w / 2, y: candidate === 'top' ? structure.minY - distance - h : structure.maxY + distance, width: w, height: h }
                : { x: candidate === 'left' ? structure.minX - distance - w : structure.maxX + distance, y: along - h / 2, width: w, height: h }
              if (![...obstacles, ...taken].some(other => overlaps(trial, other, CLEARANCE))) best = { box: trial, cost }
            }
          }
        }
        if (best) {
          box = best.box; side = candidate
          break search
        }
      }
    }
    // With no clear space within reach, fall back to the nearest edge so the label is never lost.
    if (!box) {
      const horizontal = side === 'top' || side === 'bottom'
      box = horizontal
        ? { x: rect.x + rect.width / 2 - w / 2, y: side === 'top' ? structure.minY - OUTSIDE_GAP - h : structure.maxY + OUTSIDE_GAP, width: w, height: h }
        : { x: side === 'left' ? structure.minX - OUTSIDE_GAP - w : structure.maxX + OUTSIDE_GAP, y: rect.y + rect.height / 2 - h / 2, width: w, height: h }
    }
    taken.push(box)
    const lines: OutsideLabel['lines'] = []
    let y = box.y + 0.2
    if (rect.name) { lines.push({ text: rect.name, y: y + 0.5, font: OUTSIDE_AREA_FONT, weight: 900 }); y += 0.95 }
    lines.push({ text: rect.areaText, y: y + 0.5, font: OUTSIDE_AREA_FONT, weight: 800 })
    lines.push({ text: rect.dimensionsText, y: y + 1.3, font: dimensionsFont, weight: 700 })
    const midX = box.x + box.width / 2, midY = box.y + box.height / 2
    const clamp = (value: number, low: number, high: number) => Math.min(Math.max(value, low), Math.max(low, high))
    const leader = side === 'top' ? { x1: midX, y1: box.y + box.height, x2: clamp(midX, rect.x + 0.2, rect.x + rect.width - 0.2), y2: rect.y }
      : side === 'bottom' ? { x1: midX, y1: box.y, x2: clamp(midX, rect.x + 0.2, rect.x + rect.width - 0.2), y2: rect.y + rect.height }
        : side === 'left' ? { x1: box.x + box.width, y1: midY, x2: rect.x, y2: clamp(midY, rect.y + 0.2, rect.y + rect.height - 0.2) }
          : { x1: box.x, y1: midY, x2: rect.x + rect.width, y2: clamp(midY, rect.y + 0.2, rect.y + rect.height - 0.2) }
    result.push({ id: rect.id, box, lines, leader })
  }
  return rects.map(rect => result.find(label => label.id === rect.id)!)
}

// ---- Over-unconditioned-space / overhang area labels ----------------------------------------
export interface LabelBox { x: number; y: number; width: number; height: number }
export const OVERFLOW_DUPLICATE_COVERAGE = 0.9

// Height and width estimate of one line of centred label text.
export const textBox = (text: string, font: number, centerX: number, centerY: number, factor = 0.62): LabelBox => ({
  x: centerX - text.length * font * factor / 2, y: centerY - font * 0.6, width: text.length * font * factor, height: font * 1.2,
})

// Finds where the brown overhang / over-unconditioned area label can sit inside its region without covering
// the rectangle's own labels. The region centre is used when it is already clear; otherwise the nearest clear
// spot (shrinking the text once if needed). Returns null when nothing fits, so the hatch alone marks the region.
export function placeOverflowLabel(options: {
  cells: readonly LabelBox[]; center: { x: number; y: number }; text: string; fontSize: number; avoid: readonly LabelBox[]
}): { x: number; y: number; fontSize: number } | null {
  const keys = new Set(options.cells.map(cell => `${Math.round(cell.x)},${Math.round(cell.y)}`))
  const inside = (x: number, y: number) => keys.has(`${Math.floor(x + 1e-6)},${Math.floor(y + 1e-6)}`)
  const xs = options.cells.map(cell => cell.x), ys = options.cells.map(cell => cell.y)
  const minX = Math.min(...xs), maxX = Math.max(...xs.map((x, i) => x + options.cells[i].width))
  const minY = Math.min(...ys), maxY = Math.max(...ys.map((y, i) => y + options.cells[i].height))
  for (const fontSize of [options.fontSize, Math.max(0.3, options.fontSize * 0.75)]) {
    const box = textBox(options.text, fontSize, 0, 0, 0.66)
    const halfW = box.width / 2 + 0.05, halfH = box.height / 2 + 0.05
    const fits = (x: number, y: number) =>
      [[-halfW, -halfH], [halfW, -halfH], [-halfW, halfH], [halfW, halfH], [0, 0]].every(([dx, dy]) => inside(x + dx, y + dy)) &&
      !options.avoid.some(other => x - halfW < other.x + other.width + 0.15 && x + halfW > other.x - 0.15 &&
        y - halfH < other.y + other.height + 0.15 && y + halfH > other.y - 0.15)
    if (fits(options.center.x, options.center.y)) return { ...options.center, fontSize }
    let best: { x: number; y: number; distance: number } | null = null
    for (let y = minY + halfH; y <= maxY - halfH; y += 0.5) {
      for (let x = minX + halfW; x <= maxX - halfW; x += 0.5) {
        const distance = Math.hypot(x - options.center.x, y - options.center.y)
        if ((!best || distance < best.distance) && fits(x, y)) best = { x, y, distance }
      }
    }
    if (best) return { x: best.x, y: best.y, fontSize }
  }
  return null
}
