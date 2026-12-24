import {
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFString,
  PDFStream,
  PDFRef,
  PDFArray,
  drawObject,
  PDFPage,
  type PDFFont,
  type PDFImage,
  type rgb,
} from 'pdf-lib'
import { clean, wrap, embedFonts, hex, type Fonts, type FontBytes } from '../audit-shell/review/report/kit.ts'
import type { ProjectDetailsReport } from '../utils/calculations.ts'
import type { Orientation } from '../types.ts'

const COMPASS_RING: Orientation[] = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW']
const COMPASS_LABEL_POSITIONS: Array<{ xPercent: number; yPercent: number }> = [
  { xPercent: 50, yPercent: 8 },
  { xPercent: 76, yPercent: 20 },
  { xPercent: 89, yPercent: 49 },
  { xPercent: 76, yPercent: 78 },
  { xPercent: 50, yPercent: 91 },
  { xPercent: 24, yPercent: 78 },
  { xPercent: 11, yPercent: 49 },
  { xPercent: 24, yPercent: 20 },
]

function drawPdfCompass(
  page: PDFPage,
  options: {
    x: number
    y: number
    size: number
    orientation: Orientation
    font: PDFFont
    icon: PDFImage
    color: ReturnType<typeof rgb>
  },
): void {
  const { x, y, size, orientation, font, icon, color } = options
  const iconSize = size * 0.72
  const iconX = x + (size - iconSize) / 2
  const iconY = y + (size - iconSize) / 2
  const orientationIndex = COMPASS_RING.indexOf(orientation)
  const startIndex =
    orientationIndex >= 0 ? (orientationIndex - 4 + COMPASS_RING.length) % COMPASS_RING.length : 0

  page.drawImage(icon, {
    x: iconX,
    y: iconY,
    width: iconSize,
    height: iconSize,
  })

  const labelSize = Math.max(5.5, size * 0.1)
  for (let position = 0; position < COMPASS_LABEL_POSITIONS.length; position += 1) {
    const point = COMPASS_LABEL_POSITIONS[position]
    const label = COMPASS_RING[(startIndex + position) % COMPASS_RING.length]
    const lx = x + (point.xPercent / 100) * size
    const ly = y + (1 - point.yPercent / 100) * size
    const width = font.widthOfTextAtSize(label, labelSize)
    page.drawText(label, {
      x: lx - width / 2,
      y: ly - labelSize / 2,
      size: labelSize,
      font,
      color,
    })
  }
}

interface LayoutPdfOptions {
  projectName: string
  levels: { name: string; pngDataUrl: string }[]
  initial: number
  printAll: boolean
  details: ProjectDetailsReport
  compass: string
  fonts?: FontBytes
}

const width = 612,
  height = 792,
  margin = 24,
  inner = width - 2 * margin
const pine = '#15473F',
  ink = '#183831',
  accent = '#226F62',
  muted = '#47665F',
  rule = '#D2E1DC',
  soft = '#EFF5F2',
  white = '#FFFFFF'
const number = (n: number) => n.toLocaleString('en-US', { maximumFractionDigits: 0 })
const area = (n: number) => number(n) + ' ft²'

// All sheet measurements use points from the top left, including the tab hit boxes.
class Sheet {
  page: PDFPage
  fonts: Fonts
  constructor(doc: PDFDocument, fonts: Fonts, page = doc.addPage([width, height])) {
    this.page = page
    this.fonts = fonts
  }
  box(x: number, top: number, w: number, h: number, fill: string) {
    this.page.drawRectangle({ x, y: height - top - h, width: w, height: h, color: hex(fill) })
  }
  text(
    value: string,
    x: number,
    baseline: number,
    size: number,
    color = ink,
    bold = false,
    align: 'left' | 'right' | 'center' = 'left',
    limit = inner,
  ) {
    const font = bold ? this.fonts.bold : this.fonts.regular
    let label = clean(value.replace(/\s+/g, ' '), font)
    const measure = (s: string) => font.widthOfTextAtSize(s, size)
    if (measure(label) > limit) {
      size = Math.max(Math.min(8, size), (size * limit) / measure(label))
      if (measure(label) > limit) label = wrap(label, font, size, limit - measure('…'))[0] + '…'
    }
    const offset = align === 'left' ? 0 : measure(label) / (align === 'right' ? 1 : 2)
    this.page.drawText(label, { x: x - offset, y: height - baseline, size, font, color: hex(color) })
  }
}

type Row = { label: string; value?: string; kind?: 'heading' | 'subtotal' }
function breakdown(report: ProjectDetailsReport): Row[][] {
  const groups: Row[][] = report.floorBreakdown.map((floor) => [
    { label: floor.floorName, kind: 'heading' },
    {
      label: number(floor.totalAreaFt2) + ' total  ·  ' + number(floor.conditionedAreaFt2) + ' cond.',
      kind: 'subtotal',
    },
    ...floor.rectangles.map((r) => ({
      label: r.name + (r.conditioned ? '' : ' (U)'),
      value: number(r.areaFt2),
    })),
  ])
  const { overhangs: o, overUnconditionedAreas: u } = report
  groups.push(
    [
      { label: 'Overhangs (' + o.totalAreaCount + ')', value: number(o.totalAreaFt2), kind: 'heading' },
      ...o.bySide.map((s) => ({
        label: s.side + '  ·  ' + s.areaCount + ' ' + (s.areaCount === 1 ? 'area' : 'areas'),
        value: number(s.totalAreaFt2),
      })),
      ...o.areas.map((a) => ({ label: a.floorName + '  ·  ' + a.side, value: number(a.areaFt2) })),
    ],
    [
      {
        label: 'Over unconditioned (' + u.totalAreaCount + ')',
        value: number(u.totalAreaFt2),
        kind: 'heading',
      },
      ...u.areas.map((a) => ({ label: a.floorName, value: number(a.areaFt2) })),
    ],
  )
  return groups
}

// Measure before drawing. Keep short sections together, and let oversized lists
// flow onto detail sheets with repeated headings instead of shrinking the type.
function columnsFor(groups: Row[][], fonts: Fonts, columns: number, size: number, capacity: number) {
  const result: Row[][] = [[]]
  let col = result[0]
  function next() {
    col = []
    result.push(col)
  }
  for (const group of groups) {
    const rows = group.flatMap((row) => {
      const font = row.kind === 'heading' ? fonts.bold : fonts.regular
      const available = inner / columns - 18 - (row.value ? font.widthOfTextAtSize(row.value, size) + 6 : 0)
      return wrap(row.label, font, size, available).map((label, i) => ({
        ...row,
        label,
        value: i === 0 ? row.value : undefined,
      }))
    })
    if (col.length && col.length + 1 + rows.length > capacity) next()
    else if (col.length) col.push({ label: '' })
    for (const row of rows) {
      if (col.length >= capacity) {
        next()
        if (!row.kind) col.push({ label: rows[0].label, kind: 'heading' })
      }
      col.push(row)
    }
  }
  return result
}

function drawColumns(sheet: Sheet, top: number, columns: Row[][], size: number, leading: number) {
  const w = inner / columns.length
  const h = Math.max(...columns.map((col) => col.length)) * leading + 8
  sheet.box(margin, top, inner, h, rule)
  columns.forEach((col, i) => {
    const x = margin + i * w
    sheet.box(x + 0.5, top + 0.5, w - 1, h - 1, white)
    col.forEach((row, index) => {
      const baseline = top + 4 + size + index * leading
      const heading = row.kind === 'heading'
      const color = heading ? accent : row.kind === 'subtotal' ? muted : ink
      sheet.text(row.label, x + 9, baseline, size, color, heading)
      if (row.value) sheet.text(row.value, x + w - 9, baseline, size, color, heading, 'right')
    })
  })
}
function drawTotals(sheet: Sheet, top: number, t: ProjectDetailsReport['totals']) {
  const metrics = [
    ['CONDITIONED', area(t.totalSqFt)],
    ['AVG. CEILING', t.averageCeilingHeightFt.toFixed(1) + ' ft'],
    ['VOLUME', number(t.totalVolumeFt3) + ' ft³'],
    ['WINDOWS', t.totalWindowCount + '  /  ' + area(t.totalWindowAreaFt2)],
    ['DOORS', t.totalDoorCount + '  /  ' + area(t.totalDoorAreaFt2)],
  ]
  sheet.box(margin, top, inner, 40, pine)
  metrics.forEach(([label, value], i) => {
    const w = inner / metrics.length,
      x = margin + i * w
    if (i) sheet.box(x, top + 8, 0.6, 24, '#508075')
    sheet.text(label, x + 10, top + 14, 7.5, '#BEE6D9', true)
    sheet.text(value, x + 10, top + 30, 11.8, white, true, 'left', w - 18)
  })
  sheet.box(margin, top + 40, inner, 22, soft)
  const spaces = ['Attic', 'Basement', 'Crawlspace', 'Slab']
  ;[t.totalAtticSqFt, t.totalBasementSqFt, t.totalCrawlspaceSqFt, t.totalSlabSqFt].forEach((v, i) => {
    sheet.text(
      spaces[i] + '   ' + area(v),
      margin + ((i + 0.5) * inner) / 4,
      top + 54,
      9,
      pine,
      true,
      'center',
      inner / 4 - 8,
    )
  })
}
function detailTitle(sheet: Sheet, top: number) {
  sheet.text('LAYOUT DETAILS', margin, top + 13, 8, pine, true)
  sheet.text(
    'Areas in ft²    ·    Cond. = conditioned    ·    (U) = unconditioned',
    width - margin,
    top + 13,
    8,
    muted,
    false,
    'right',
  )
}

type Tab = { x: number; top: number; w: number; h: number; name: string }
// Chrome supports Hide actions on push buttons, but ignores SetOCGState on links.
// A read-only button displays each plan without the blue editable-field highlight.
// Adobe's browser extension stacks fields by position rather than file order, so a plan must never overlap
// the tabs: it would cover the first one. Each tab's highlight is its own field over that tab only.
// The opening plan is part of the page itself, so returning to it only needs the other plans hidden.
function addFloorControls(
  doc: PDFDocument,
  page: PDFPage,
  tabs: Tab[],
  initial: number,
  plans: Sheet[],
  marks: Sheet[],
  planRect: number[],
) {
  const ctx = doc.context
  const widget = { Type: 'Annot', Subtype: 'Widget', FT: 'Btn', P: page.ref, H: 'N' }
  const pushButton = 1 << 16
  const tabRect = ({ x, top, w, h }: Tab) => [x, height - top - h, x + w, height - top]
  // Reuse the exact drawing and its resources for the widget and static fallback.
  const appearanceOf = ({ page: drawing }: Sheet, box: number[]) => {
    const contents = drawing.node.lookup(PDFName.of('Contents'), PDFArray)
    const appearance = contents.get(0)
    if (!(appearance instanceof PDFRef)) throw new Error('Missing floor appearance')
    const stream = contents.lookup(0, PDFStream)
    stream.dict.set(PDFName.of('Type'), PDFName.of('XObject'))
    stream.dict.set(PDFName.of('Subtype'), PDFName.of('Form'))
    stream.dict.set(PDFName.of('BBox'), ctx.obj(box))
    stream.dict.set(PDFName.of('Resources'), drawing.node.Resources()!)
    return appearance
  }
  const show = (name: string, box: number[], appearance: PDFRef, visible: boolean) =>
    ctx.register(ctx.obj({ ...widget, Ff: pushButton | 1, T: PDFString.of(name), F: visible ? 4 : 6, Rect: box, AP: { N: appearance } }))
  const fields = plans.flatMap((plan, i) => {
    const appearance = appearanceOf(plan, planRect)
    if (i !== initial) return [show('Plan' + i, planRect, appearance, false)]
    page.pushOperators(drawObject(page.node.newXObject('OpeningFloor', appearance)))
    return []
  })
  marks.forEach((mark, i) => {
    const box = tabRect(tabs[i])
    fields.push(show('Mark' + i, box, appearanceOf(mark, box), i === initial))
  })
  // One field per action, hides first, matching how Acrobat writes them.
  const switchTo = (chosen: number) => {
    const steps = tabs.flatMap((_, i) => [...(i === initial ? [] : ['Plan' + i]), 'Mark' + i].map((name) => ({ name, hide: i !== chosen })))
    let action: { S: string; T: PDFString; H: boolean; Next?: unknown } | undefined
    for (const { name, hide } of steps.sort((a, b) => Number(a.hide) - Number(b.hide)))
      action = { S: 'Hide', T: PDFString.of(name), H: hide, ...(action ? { Next: action } : {}) }
    return action as Parameters<typeof ctx.obj>[0]
  }
  // Transparent controls above the drawing use native PDF actions, without scripts.
  const blank = ctx.register(ctx.formXObject([], { BBox: [0, 0, 1, 1] }))
  tabs.forEach((tab, i) => {
    fields.push(
      ctx.register(
        ctx.obj({
          ...widget,
          Ff: pushButton,
          F: 4,
          T: PDFString.of('Tab' + i),
          TU: PDFHexString.fromText('Show ' + tab.name),
          Rect: tabRect(tab),
          AP: { N: blank },
          A: switchTo(i),
        }),
      ),
    )
  })
  fields.forEach((field) => page.node.addAnnot(field))
  doc.catalog.set(PDFName.of('AcroForm'), ctx.obj({ Fields: fields, NeedAppearances: false }))
}

export async function createLayoutPdf({
  projectName,
  levels,
  initial,
  printAll,
  details,
  compass,
  fonts: bytes,
}: LayoutPdfOptions) {
  if (!levels.length) throw new Error('At least one floor is required.')
  const doc = await PDFDocument.create()
  doc.setTitle(projectName + ' — Home Layout')
  const fonts = await embedFonts(doc, bytes)
  const icon = await doc.embedPng(compass)
  const interactive = !printAll && levels.length > 1
  const opening = levels[initial] ? initial : 0
  const count = interactive ? levels.length : 1
  const across = Math.min(6, count)
  const tabWidth = (inner + 4) / across - 4
  const tabs = levels.map(({ name }, i) => ({
    name,
    x: margin + (i % across) * (tabWidth + 4),
    top: 60 + Math.floor(i / across) * 27,
    w: tabWidth,
    h: 23,
  }))
  const planTop = 64 + Math.ceil(count / across) * 27
  const planWidth = Math.min(inner, ((height - planTop - 135) * 4) / 3)
  const planHeight = (planWidth * 3) / 4
  const summaryTop = planTop + planHeight + 7
  const groups = breakdown(details)
  const detailTop = summaryTop + 82
  const available = 761 - detailTop - 8
  let compact: Row[][] | undefined
  let size = 9
  for (const fontSize of [9, 8.5, 8]) {
    for (const n of [3, 4]) {
      const cols = columnsFor(groups, fonts, n, fontSize, Math.floor(available / (fontSize + 1.5)))
      if (cols.length <= n) {
        compact = cols
        size = fontSize
        break
      }
    }
    if (compact) break
  }
  const newSheet = (title: string) => {
    const sheet = new Sheet(doc, fonts)
    sheet.text(title, margin, 27, 8.5, accent, true)
    sheet.text(projectName, margin, 47, 18, pine, true, 'left', 402)
    const orientation = details.totals.frontDoorOrientation
    sheet.text('FRONT DOOR', 532, 27, 7.5, muted, true, 'right')
    sheet.text(orientation, 532, 44, 13, pine, true, 'right')
    drawPdfCompass(sheet.page, {
      x: 540,
      y: height - 55,
      size: 46,
      orientation,
      font: fonts.bold,
      icon,
      color: hex(pine),
    })
    return sheet
  }

  for (let sheetIndex = 0; sheetIndex < (printAll ? levels.length : 1); sheetIndex++) {
    const sheet = newSheet('HOME LAYOUT')
    const plans: Sheet[] = [], marks: Sheet[] = []
    const drawTab = (target: Sheet, { name, x, top, w, h }: Tab, active: boolean) => {
      target.box(x, top, w, h, active ? pine : soft)
      target.text(name, x + w / 2, top + 15, 9.5, active ? white : pine, true, 'center', w - 10)
    }
    if (interactive) for (const tab of tabs) {
      drawTab(sheet, tab, false)
      const mark = new Sheet(doc, fonts, PDFPage.create(doc))
      drawTab(mark, tab, true)
      marks.push(mark)
    }
    for (const i of interactive ? levels.keys() : [sheetIndex]) {
      // A detached page lets us draw each appearance using the same sheet primitives.
      const plan = interactive ? new Sheet(doc, fonts, PDFPage.create(doc)) : sheet
      if (interactive) plans.push(plan)
      if (interactive) plan.box(margin, planTop, inner, planHeight, white)
      else {
        plan.box(margin, 60, inner, planTop + planHeight - 60, white)
        drawTab(plan, { ...tabs[0], name: levels[i].name }, true)
      }
      const image = await doc.embedPng(levels[i].pngDataUrl)
      plan.page.drawImage(image, {
        x: (width - planWidth) / 2,
        y: height - planTop - planHeight,
        width: planWidth,
        height: planHeight,
      })
    }
    if (interactive)
      addFloorControls(doc, sheet.page, tabs, opening, plans, marks, [margin, height - planTop - planHeight, width - margin, height - planTop])
    drawTotals(sheet, summaryTop, details.totals)
    if (compact) {
      detailTitle(sheet, detailTop - 20)
      const leading = Math.min(size + 4, available / Math.max(...compact.map((c) => c.length)))
      drawColumns(sheet, detailTop, compact, size, leading)
    } else {
      sheet.text(
        'Layout details continue on page ' + (printAll ? levels.length + 1 : 2) + '.',
        margin,
        detailTop,
        10,
        pine,
        true,
      )
    }
    if (interactive)
      sheet.text(
        'Select a floor above. If the tabs are inactive, open this PDF in desktop Chrome.',
        margin,
        771,
        8,
        muted,
      )
  }
  if (!compact) {
    let cols = columnsFor(groups, fonts, 3, 10, 50)
    // Balance the larger detail page instead of leaving a single long column.
    if (cols.length < 3) {
      for (const capacity of [22, 30, 40]) {
        const balanced = columnsFor(groups, fonts, 3, 10, capacity)
        if (balanced.length <= 3) {
          cols = balanced
          break
        }
      }
    }
    for (let start = 0; start < cols.length; start += 3) {
      const sheet = newSheet('HOME LAYOUT   /   DETAILS')
      detailTitle(sheet, 64)
      drawColumns(sheet, 85, cols.slice(start, start + 3), 10, 13)
    }
  }
  doc.getPages().forEach((page, i) => {
    const label = i + 1 + ' / ' + doc.getPageCount()
    page.drawText(label, {
      x: width - margin - fonts.bold.widthOfTextAtSize(label, 8),
      y: 21,
      font: fonts.bold,
      size: 8,
      color: hex(muted),
    })
  })
  return doc.save()
}
