import { PDFDocument, StandardFonts, rgb, pushGraphicsState, popGraphicsState, moveTo, lineTo, appendBezierCurve, closePath, clip,
  endPath, type PDFFont, type PDFImage, type PDFPage } from 'pdf-lib'
import { iconPaths, type IconName } from './icons.ts'

export const PAGE = { width: 792, height: 612 } as const
export interface Fonts { regular: PDFFont; medium: PDFFont; semibold: PDFFont; bold: PDFFont }
export interface FontBytes { regular: Uint8Array; medium: Uint8Array; semibold: Uint8Array; bold: Uint8Array }

export const hex = (value: string) => rgb(parseInt(value.slice(1, 3), 16) / 255, parseInt(value.slice(3, 5), 16) / 255, parseInt(value.slice(5, 7), 16) / 255)
export function mix(a: string, b: string, amount: number) {
  const channel = (start: number) => Math.round(parseInt(a.slice(start, start + 2), 16) * (1 - amount) + parseInt(b.slice(start, start + 2), 16) * amount)
  return `#${[1, 3, 5].map(start => channel(start).toString(16).padStart(2, '0')).join('')}`
}
export const tint = (color: string, amount = 0.88) => mix(color, '#ffffff', amount)
export const shade = (color: string, amount = 0.3) => mix(color, '#000000', amount)

export async function embedFonts(pdf: PDFDocument, bytes?: FontBytes): Promise<Fonts> {
  if (bytes) {
    const { default: fontkit } = await import('@pdf-lib/fontkit')
    pdf.registerFontkit(fontkit)
    return {
      regular: await pdf.embedFont(bytes.regular, { subset: true }), medium: await pdf.embedFont(bytes.medium, { subset: true }),
      semibold: await pdf.embedFont(bytes.semibold, { subset: true }), bold: await pdf.embedFont(bytes.bold, { subset: true }),
    }
  }
  const regular = await pdf.embedFont(StandardFonts.Helvetica)
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold)
  return { regular, medium: regular, semibold: bold, bold }
}

const replacements: Record<string, string> = { '−': '-', '≤': '<=', '≥': '>=', '′': "'", '″': '"', '→': '->', '✓': 'Yes', '\u00a0': ' ', '•': '·' }
const characterSets = new WeakMap<PDFFont, Set<number>>()
function characters(font: PDFFont) {
  let set = characterSets.get(font)
  if (!set) { set = new Set(font.getCharacterSet()); characterSets.set(font, set) }
  return set
}
export function clean(text: string, font: PDFFont) {
  const codes = characters(font)
  return Array.from(text.normalize('NFC'), char => codes.has(char.codePointAt(0)!) || char === '\n' ? char :
    replacements[char] ?? `\\u{${char.codePointAt(0)!.toString(16).toUpperCase()}}`).join('')
}
export function wrap(text: string, font: PDFFont, size: number, width: number) {
  return clean(text.replace(/\r\n?/g, '\n').replaceAll('\t', '    '), font).split('\n').flatMap(paragraph => {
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

export interface TextOptions {
  size?: number; font?: keyof Fonts; color?: string; align?: 'left' | 'center' | 'right'
  width?: number; lineHeight?: number; maxLines?: number; opacity?: number
}
export interface RectOptions { fill?: string; stroke?: string; strokeWidth?: number; radius?: number; opacity?: number }

const roundedPath = (w: number, h: number, r: number) => {
  const k = Math.min(r, w / 2, h / 2)
  return `M${k} 0H${w - k}A${k} ${k} 0 0 1 ${w} ${k}V${h - k}A${k} ${k} 0 0 1 ${w - k} ${h}H${k}A${k} ${k} 0 0 1 0 ${h - k}V${k}A${k} ${k} 0 0 1 ${k} 0Z`
}
const polar = (cx: number, cy: number, r: number, degrees: number) => {
  const radians = degrees * Math.PI / 180
  return { x: cx + r * Math.cos(radians), y: cy + r * Math.sin(radians) }
}

// Top-left based drawing surface over a pdf-lib page.
export class Canvas {
  pdf: PDFDocument
  fonts: Fonts
  page!: PDFPage
  constructor(pdf: PDFDocument, fonts: Fonts) { this.pdf = pdf; this.fonts = fonts }
  addPage() { this.page = this.pdf.addPage([PAGE.width, PAGE.height]); return this.page }

  rect(x: number, y: number, w: number, h: number, options: RectOptions = {}) {
    const { fill, stroke, strokeWidth = 0.75, radius = 0, opacity } = options
    if (!fill && !stroke) return
    if (radius > 0) {
      this.page.drawSvgPath(roundedPath(w, h, radius), { x, y: PAGE.height - y, color: fill ? hex(fill) : undefined,
        borderColor: stroke ? hex(stroke) : undefined, borderWidth: stroke ? strokeWidth : 0, opacity, borderOpacity: opacity })
      return
    }
    this.page.drawRectangle({ x, y: PAGE.height - y - h, width: w, height: h, color: fill ? hex(fill) : undefined,
      borderColor: stroke ? hex(stroke) : undefined, borderWidth: stroke ? strokeWidth : 0, opacity, borderOpacity: opacity })
  }
  shadowRect(x: number, y: number, w: number, h: number, radius: number, fill = '#ffffff', stroke = '#e2e8f0') {
    for (const [offset, opacity] of [[3.2, 0.025], [2.2, 0.035], [1.2, 0.05]] as const)
      this.rect(x - 0.5, y + offset, w + 1, h, { fill: '#0f172a', radius: radius + 0.5, opacity })
    this.rect(x, y, w, h, { fill, stroke, strokeWidth: 0.6, radius })
  }
  line(x1: number, y1: number, x2: number, y2: number, color = '#e2e8f0', width = 0.75, dash?: number[]) {
    this.page.drawLine({ start: { x: x1, y: PAGE.height - y1 }, end: { x: x2, y: PAGE.height - y2 }, thickness: width, color: hex(color), dashArray: dash })
  }
  circle(cx: number, cy: number, r: number, options: RectOptions = {}) {
    this.page.drawCircle({ x: cx, y: PAGE.height - cy, size: r, color: options.fill ? hex(options.fill) : undefined,
      borderColor: options.stroke ? hex(options.stroke) : undefined, borderWidth: options.stroke ? options.strokeWidth ?? 0.75 : 0, opacity: options.opacity })
  }
  path(d: string, x: number, y: number, options: { fill?: string; stroke?: string; width?: number; scale?: number; opacity?: number; cap?: 'round' | 'butt' } = {}) {
    this.page.drawSvgPath(d, { x, y: PAGE.height - y, scale: options.scale, color: options.fill ? hex(options.fill) : undefined,
      borderColor: options.stroke ? hex(options.stroke) : undefined, borderWidth: options.stroke ? options.width ?? 1 : 0, opacity: options.opacity,
      borderOpacity: options.opacity, borderLineCap: options.cap === 'round' ? 1 : 0 })
  }

  lines(text: string, size: number, font: keyof Fonts, width: number) { return wrap(text, this.fonts[font], size, width) }
  textWidth(text: string, size: number, font: keyof Fonts = 'regular') { return this.fonts[font].widthOfTextAtSize(clean(text, this.fonts[font]), size) }
  textHeight(text: string, options: TextOptions & { width: number }) {
    const { size = 9, font = 'regular', lineHeight = size * 1.32, maxLines } = options
    const count = this.lines(text, size, font, options.width).length
    return Math.min(count, maxLines ?? count) * lineHeight
  }
  text(text: string, x: number, y: number, options: TextOptions = {}) {
    const { size = 9, font = 'regular', color = '#0f172a', align = 'left', lineHeight = size * 1.32, maxLines, opacity } = options
    const face = this.fonts[font]
    let lines = options.width ? this.lines(text, size, font, options.width) : clean(text, face).split('\n')
    if (maxLines && lines.length > maxLines) {
      lines = lines.slice(0, maxLines)
      let last = lines[maxLines - 1]
      while (last.length > 1 && face.widthOfTextAtSize(`${last}…`, size) > (options.width ?? Infinity)) last = last.slice(0, -1)
      lines[maxLines - 1] = `${last.trimEnd()}…`
    }
    lines.forEach((line, index) => {
      const width = face.widthOfTextAtSize(line, size)
      const left = align === 'center' ? x - width / 2 : align === 'right' ? x - width : x
      this.page.drawText(line, { x: left, y: PAGE.height - y - index * lineHeight - size * 0.86, size, font: face, color: hex(color), opacity })
    })
    return lines.length * lineHeight
  }
  pill(x: number, y: number, label: string, options: { bg: string; fg: string; size?: number; height?: number; icon?: IconName; dot?: boolean; font?: keyof Fonts; align?: 'left' | 'right' }) {
    const size = options.size ?? 7.4, height = options.height ?? size + 8, font = options.font ?? 'semibold'
    const lead = options.icon ? size + 4 : options.dot ? 9 : 0
    const width = this.textWidth(label, size, font) + 14 + lead
    const left = options.align === 'right' ? x - width : x
    this.rect(left, y, width, height, { fill: options.bg, radius: height / 2 })
    if (options.icon) this.icon(options.icon, left + 7, y + (height - size - 1) / 2, size + 1, options.fg, 1.7)
    else if (options.dot) this.circle(left + 9, y + height / 2, 2.2, { fill: options.fg })
    this.text(label, left + 7 + lead, y + (height - size) / 2 - 0.2, { size, font, color: options.fg })
    return width
  }
  icon(name: IconName, x: number, y: number, size: number, color: string, strokeWidth = 1.6) {
    this.path(iconPaths[name], x, y, { stroke: color, width: strokeWidth, scale: size / 24, cap: 'round' })
  }
  iconChip(name: IconName, x: number, y: number, size: number, bg: string, fg: string, radius = size * 0.3) {
    this.rect(x, y, size, size, { fill: bg, radius })
    this.icon(name, x + size * 0.22, y + size * 0.22, size * 0.56, fg, 1.7)
  }
  bar(x: number, y: number, w: number, h: number, ratio: number, fill: string, track = '#e2e8f0') {
    this.rect(x, y, w, h, { fill: track, radius: h / 2 })
    if (ratio > 0) this.rect(x, y, Math.max(h, w * Math.min(1, ratio)), h, { fill, radius: h / 2 })
  }
  // Arc along a circle, in degrees clockwise from 12 o'clock.
  arc(cx: number, cy: number, r: number, from: number, to: number, color: string, width: number, cap: 'round' | 'butt' = 'butt') {
    const sweep = to - from
    if (sweep <= 0) return
    if (sweep >= 359.9) { this.circle(cx, cy, r, { stroke: color, strokeWidth: width }); return }
    const start = polar(0, 0, r, from - 90), end = polar(0, 0, r, to - 90)
    this.path(`M${start.x} ${start.y}A${r} ${r} 0 ${sweep > 180 ? 1 : 0} 1 ${end.x} ${end.y}`, cx, cy, { stroke: color, width, cap })
  }
  donut(cx: number, cy: number, r: number, thickness: number, segments: readonly { value: number; color: string }[], track = '#e2e8f0') {
    const total = segments.reduce((sum, item) => sum + item.value, 0)
    this.circle(cx, cy, r, { stroke: track, strokeWidth: thickness })
    if (total <= 0) return
    let angle = 0
    const gap = segments.filter(item => item.value > 0).length > 1 ? 2.2 : 0
    for (const item of segments) {
      const sweep = item.value / total * 360
      this.arc(cx, cy, r, angle + gap / 2, angle + sweep - gap / 2, item.color, thickness)
      angle += sweep
    }
  }
  // Semicircle gauge: value position along the arc, with coloured bands drawn behind it.
  gauge(cx: number, cy: number, r: number, thickness: number, bands: readonly { to: number; color: string }[], max: number, value: number | null) {
    let from = 0
    for (const band of bands) {
      this.arc(cx, cy, r, -90 + from / max * 180, -90 + Math.min(band.to, max) / max * 180, band.color, thickness)
      from = band.to
    }
    if (value !== null && Number.isFinite(value)) {
      const angle = Math.min(1, Math.max(0, value / max)) * 180 - 180
      const tip = polar(cx, cy, r - thickness / 2 - 2, angle), base = polar(cx, cy, 4, angle)
      this.line(base.x, base.y, tip.x, tip.y, '#0f172a', 2)
      this.circle(cx, cy, 4.6, { fill: '#0f172a' })
      this.circle(cx, cy, 1.8, { fill: '#ffffff' })
    }
  }
  async image(image: PDFImage, x: number, y: number, w: number, h: number, options: { radius?: number; fit?: 'cover' | 'contain' } = {}) {
    const scale = (options.fit === 'contain' ? Math.min : Math.max)(w / image.width, h / image.height)
    const dw = image.width * scale, dh = image.height * scale
    const left = x + (w - dw) / 2, top = y + (h - dh) / 2
    const r = Math.min(options.radius ?? 0, w / 2, h / 2)
    const px = x, py = PAGE.height - y - h
    const k = r * 0.5523
    const ops = [pushGraphicsState()]
    if (options.fit === 'contain' && !options.radius) ops.push(moveTo(px, py), lineTo(px + w, py), lineTo(px + w, py + h), lineTo(px, py + h), closePath(), clip(), endPath())
    else ops.push(
      moveTo(px + r, py), lineTo(px + w - r, py), appendBezierCurve(px + w - r + k, py, px + w, py + r - k, px + w, py + r),
      lineTo(px + w, py + h - r), appendBezierCurve(px + w, py + h - r + k, px + w - r + k, py + h, px + w - r, py + h),
      lineTo(px + r, py + h), appendBezierCurve(px + r - k, py + h, px, py + h - r + k, px, py + h - r),
      lineTo(px, py + r), appendBezierCurve(px, py + r - k, px + r - k, py, px + r, py), closePath(), clip(), endPath())
    this.page.pushOperators(...ops)
    this.page.drawImage(image, { x: left, y: PAGE.height - top - dh, width: dw, height: dh })
    this.page.pushOperators(popGraphicsState())
  }
}
