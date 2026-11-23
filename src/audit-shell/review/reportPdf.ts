import { PDFDocument, StandardFonts, rgb, type PDFPage, type PDFFont } from 'pdf-lib'
import type { ReportData, ReportGroup } from './reportData.ts'

export interface ReportImage {
  label: string
  caption?: string
  bytes: Uint8Array
  format: 'png' | 'jpg'
}
export const reportTheme = {
  id: 'home-audit', version: 1, title: 'Residential Energy Assessment',
  navy: rgb(.06, .15, .29), blue: rgb(.08, .32, .60), ink: rgb(.14, .20, .29),
  muted: rgb(.29, .36, .46), pale: rgb(.94, .97, 1), line: rgb(.82, .88, .94), margin: 44,
}

function supported(text: string, font: PDFFont) {
  const replacements: Record<string, string> = { '−': '-', '≤': '<=', '≥': '>=', '′': "'", '″': '"', '→': '->', '✓': 'Yes', ' ': ' ' }
  const codes = new Set(font.getCharacterSet())
  return Array.from(text.normalize('NFC'), char => codes.has(char.codePointAt(0)!) || char === '\n' ? char :
    replacements[char] ?? `\\u{${char.codePointAt(0)!.toString(16).toUpperCase()}}`).join('')
}

export function wrapReportText(text: string, font: PDFFont, size: number, width: number) {
  return supported(text.replace(/\r\n?/g, '\n').replaceAll('\t', '    '), font).split('\n').flatMap(paragraph => {
    const lines: string[] = []
    let line = ''
    for (const word of paragraph.split(/ +/)) {
      const combined = line ? `${line} ${word}` : word
      if (font.widthOfTextAtSize(combined, size) <= width) { line = combined; continue }
      if (line) lines.push(line)
      line = ''
      for (const char of word) {
        if (font.widthOfTextAtSize(line + char, size) > width) { lines.push(line); line = '' }
        line += char
      }
    }
    return [...lines, line]
  })
}

export async function renderReport(data: ReportData, options: {
  generatedAt: string; floors?: readonly ReportImage[]; photos?: readonly ReportImage[]
}) {
  const pdf = await PDFDocument.create()
  pdf.setTitle(reportTheme.title)
  pdf.setCreator('Home Audit')
  pdf.setCreationDate(new Date(options.generatedAt))
  const normal = await pdf.embedFont(StandardFonts.Helvetica)
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold)
  const t = reportTheme
  const x = t.margin, width = 612 - 2 * x
  let page: PDFPage
  let y = 0
  let section = ''
  const text = (line: string, left: number, top: number, size: number, font = normal, color = t.ink) =>
    page.drawText(supported(line, font), { x: left, y: top - size, size, font, color })
  const newPage = (landscape = false) => {
    page = pdf.addPage(landscape ? [792, 612] : [612, 792])
    const { width: w, height } = page.getSize()
    page.drawRectangle({ x: 0, y: height - 55, width: w, height: 55, color: t.navy })
    text('HOME AUDIT', x, height - 18, 14, bold, rgb(1, 1, 1))
    text('ASSESSMENT REPORT', w - x - 122, height - 21, 9, bold, rgb(.83, .89, .97))
    y = height - 76
  }
  const ensure = (height: number, continuing = true) => {
    if (y - height >= 53) return
    newPage()
    if (continuing && section) {
      text(`${section} (continued)`, x, y, 12, bold, t.blue)
      y -= 24
    }
  }
  const title = (value: string, depth: number) => {
    const size = depth === 0 ? 19 : depth === 1 ? 13 : 11
    const left = x + Math.min(3, depth) * 9
    const lines = wrapReportText(value, bold, size, 612 - x - left)
    ensure(Math.min(160, lines.length * (size + 4)) + 30)
    y -= depth === 0 ? 13 : 6
    for (const line of lines) { ensure(size + 4); text(line, left, y, size, bold, t.blue); y -= size + 4 }
  }
  const group = (g: ReportGroup, depth: number) => {
    title(g.title, depth)
    const left = x + Math.min(depth, 3) * 9
    const labelWidth = 155
    for (const line of g.lines) {
      const label = wrapReportText(line.label, bold, 10, labelWidth - 12)
      const value = wrapReportText(line.text, normal, 10.5, 612 - x - left - labelWidth)
      const count = Math.max(label.length, value.length)
      ensure(Math.min(count, 3) * 14 + 7)
      for (let i = 0; i < count; i++) {
        ensure(17)
        if (label[i]) text(label[i], left, y, 10, bold)
        if (value[i]) text(value[i], left + labelWidth, y, 10.5)
        y -= 14
      }
      page.drawLine({ start: { x: left, y: y - 1 }, end: { x: 612 - x, y: y - 1 }, thickness: .5, color: t.line })
      y -= 6
    }
    for (const child of g.children) group(child, depth + 1)
  }
  const fitImage = async (image: ReportImage, left: number, top: number, w: number, h: number) => {
    let embedded
    try { embedded = await (image.format === 'png' ? pdf.embedPng(image.bytes) : pdf.embedJpg(image.bytes)) }
    catch (error) { throw new Error(`Cannot embed "${image.label}" in the report.`, { cause: error }) }
    const size = embedded.scaleToFit(w, h)
    page.drawImage(embedded, { x: left + (w - size.width) / 2, y: top - size.height, ...size })
  }
  newPage()
  page!.drawRectangle({ x, y: 792 - 182, width, height: 112, color: t.pale })
  text(t.title, x + 16, y - 9, 25, bold, t.navy)
  y -= 48
  for (const line of wrapReportText([data.address, data.addressDetails].filter(Boolean).join('\n') || 'Property address not recorded', bold, 13, width - 32)) {
    ensure(17); text(line, x + 16, y, 13, bold); y -= 17
  }
  for (const line of wrapReportText(`${data.status}  |  Report date: ${options.generatedAt.slice(0, 10)}`, normal, 10, width - 32)) {
    ensure(14); text(line, x + 16, y, 10, normal, t.muted); y -= 14
  }
  y = Math.min(y - 28, 603)
  for (const g of data.groups) {
    let first = g
    let lead = 43
    while (!first.lines.length && first.children.length) { lead += 23; first = first.children[0] }
    ensure(Math.min(225, lead + 24), false)
    section = g.title
    group(g, 0)
  }
  const floors = options.floors ?? []
  const floorSlotWidth = floors.length === 1 ? width : (792 - 2 * x - 20) / 2
  const floorLabelLines = floors.map(floor => wrapReportText(floor.label, bold, 12, floorSlotWidth))
  const labelBand = Math.max(25, ...floorLabelLines.map(lines => lines.length * 15 + 10))
  for (let i = 0; i < floors.length; i += 2) {
    const single = floors.length === 1
    newPage(!single)
    text(i ? 'Home Layout floorplans (continued)' : 'Home Layout floorplans', x, y, 19, bold, t.blue)
    y -= 31
    const w = floorSlotWidth
    for (const [column, image] of floors.slice(i, i + 2).entries()) {
      const left = x + column * (w + 20)
      const available = y - labelBand - 53
      if (available < 100) throw new Error('A floor name is too long to lay out without clipping. Shorten it in Home Layout or use its standalone export.')
      for (const [line, value] of floorLabelLines[i + column].entries()) text(value, left, y - line * 15, 12, bold)
      await fitImage(image, left, y - labelBand, w, Math.min(available, single ? 515 : 340))
    }
  }
  if (options.photos?.length) {
    section = 'Selected photographs'
    newPage()
    title(section, 0)
    for (const photo of options.photos) {
      ensure(245)
      title(photo.label, 1)
      ensure(194)
      await fitImage(photo, x, y, width, 184)
      y -= 192
      if (photo.caption) for (const line of wrapReportText(photo.caption, normal, 10.5, width)) {
        ensure(16); text(line, x, y, 10.5); y -= 15
      }
      y -= 12
    }
  }
  const pages = pdf.getPages()
  for (const [index, current] of pages.entries()) {
    page = current
    const w = page.getWidth()
    page.drawLine({ start: { x, y: 42 }, end: { x: w - x, y: 42 }, thickness: 1, color: t.line })
    text('Home Audit  |  Residential Energy Assessment', x, 33, 9, normal, t.muted)
    text(`${index + 1} / ${pages.length}`, w - x - 40, 33, 9, bold, t.muted)
  }
  return pdf.save()
}
