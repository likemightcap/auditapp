import { Canvas, PAGE, tint } from './kit.ts'
import { faint, ink, muted, sections, type SectionKey } from './theme.ts'

export interface Block {
  span: number
  measure(c: Canvas, width: number): number
  draw(c: Canvas, x: number, y: number, width: number, height: number): void
  // Splits a tall block so the first part fits in maxHeight; null when it cannot be split.
  split?(c: Canvas, width: number, maxHeight: number): [Block, Block] | null
}

const spacer = (span: number): Block => ({ span, measure: () => 0, draw: () => undefined })
export const MARGIN = 36
const TOP = 66
const BOTTOM = PAGE.height - 38
export const CONTENT_WIDTH = PAGE.width - 2 * MARGIN
const GAP = 12

export class Flow {
  canvas: Canvas
  y = TOP
  section: SectionKey = 'overview'
  subtitle = ''
  address: string
  accents: (string | null)[] = []
  continued = false
  constructor(canvas: Canvas, address: string) { this.canvas = canvas; this.address = address }

  // A page with the section header band; null accent marks pages without footer chrome (the cover).
  private newPage(withHeader = true) {
    const c = this.canvas
    c.addPage()
    this.accents.push(withHeader ? sections[this.section].accent : null)
    this.y = TOP
    if (!withHeader) return
    const { accent, icon, name } = sections[this.section]
    c.rect(0, 0, PAGE.width, 5, { fill: accent })
    c.iconChip(icon, MARGIN, 20, 28, tint(accent, 0.86), accent)
    c.text(this.continued ? `${name} (continued)` : name, MARGIN + 38, 20, { size: 15, font: 'bold', color: ink })
    if (this.subtitle) c.text(this.subtitle, MARGIN + 38, 38, { size: 8.5, color: muted })
    c.text(this.address, PAGE.width - MARGIN, 24, { size: 8, color: faint, align: 'right', width: 260, maxLines: 1 })
    c.text('Residential Energy Assessment', PAGE.width - MARGIN, 36, { size: 7.5, color: faint, align: 'right' })
  }
  begin(section: SectionKey, subtitle = '') {
    this.section = section
    this.subtitle = subtitle
    this.continued = false
    this.newPage()
  }
  blankPage() { this.newPage(false) }
  space(height: number) { this.y += height }
  remaining() { return BOTTOM - this.y }
  ensure(height: number) {
    if (this.y + height <= BOTTOM) return
    this.continued = true
    this.newPage()
  }
  heading(text: string, note?: string) {
    this.ensure(30)
    const c = this.canvas
    const accent = sections[this.section].accent
    c.rect(MARGIN, this.y + 1, 3, 13, { fill: accent, radius: 1.5 })
    c.text(text, MARGIN + 10, this.y, { size: 11, font: 'bold', color: ink })
    if (note) c.text(note, PAGE.width - MARGIN, this.y + 2, { size: 8, color: muted, align: 'right' })
    this.y += 22
  }

  // Lays blocks out left to right by span (12 columns) and wraps to new rows.
  grid(blocks: readonly Block[]) {
    let row: Block[] = [], used = 0
    for (const block of blocks) {
      if (row.length && used + block.span > 12) { this.row(row); row = []; used = 0 }
      row.push(block); used += block.span
    }
    if (row.length) this.row(used < 12 && row.length > 1 || used < 12 && row[0].span < 6 ? [...row, spacer(12 - used)] : row)
  }
  row(blocks: Block[]) {
    const c = this.canvas
    const totalSpan = blocks.reduce((sum, block) => sum + block.span, 0)
    const unit = (CONTENT_WIDTH - GAP * (blocks.length - 1)) / totalSpan
    let left = MARGIN
    let items = blocks.map(block => {
      const item = { block, width: block.span * unit, x: left }
      left += item.width + GAP
      return item
    })
    while (items.length) {
      const heights = items.map(item => item.block.measure(c, item.width))
      const rowHeight = Math.max(...heights)
      const available = BOTTOM - this.y
      if (rowHeight <= available) {
        items.forEach(item => item.block.draw(c, item.x, this.y, item.width, rowHeight))
        this.y += rowHeight + GAP
        return
      }
      if (this.y > TOP + 1) { this.continued = true; this.newPage(); continue }
      // Taller than a whole page: split what can be split and continue the rest on the next page.
      const next: typeof items = []
      for (const item of items) {
        const parts = item.block.split?.(c, item.width, available)
        if (parts) {
          parts[0].draw(c, item.x, this.y, item.width, parts[0].measure(c, item.width))
          next.push({ ...item, block: parts[1] })
        } else item.block.draw(c, item.x, this.y, item.width, Math.min(available, item.block.measure(c, item.width)))
      }
      this.continued = true
      this.newPage()
      items = next
    }
  }

  // Footer with page numbers in each page's accent, once the total is known.
  finish() {
    const c = this.canvas
    const pages = c.pdf.getPages()
    pages.forEach((page, index) => {
      const accent = this.accents[index]
      if (accent === null) return
      c.page = page
      c.line(MARGIN, PAGE.height - 28, PAGE.width - MARGIN, PAGE.height - 28, '#e2e8f0', 0.75)
      c.text(`Home Audit  ·  ${this.address}`, MARGIN, PAGE.height - 22, { size: 7.5, color: faint, width: 420, maxLines: 1 })
      c.pill(PAGE.width - MARGIN, PAGE.height - 24, `${index + 1} / ${pages.length}`, { bg: tint(accent, 0.88), fg: accent, size: 7, height: 13, align: 'right' })
    })
  }
}
