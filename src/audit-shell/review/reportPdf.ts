import { PDFDocument, rgb, type PDFFont } from 'pdf-lib'
import type { ReportData } from './reportData.ts'
import { Canvas, embedFonts, type FontBytes } from './report/kit.ts'
import { Flow } from './report/flow.ts'
import type { ReportContext } from './report/metrics.ts'
import * as pages from './report/pages.ts'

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
  generatedAt: string; context: ReportContext; fonts?: FontBytes
  floors?: readonly ReportImage[]; photos?: readonly ReportImage[]; hero?: ReportImage; logo?: ReportImage
}) {
  const pdf = await PDFDocument.create()
  pdf.setTitle(reportTheme.title)
  pdf.setCreator('Home Audit')
  pdf.setCreationDate(new Date(options.generatedAt))
  const canvas = new Canvas(pdf, await embedFonts(pdf, options.fonts))
  const embed = async (image: ReportImage) => {
    try { return await (image.format === 'png' ? pdf.embedPng(image.bytes) : pdf.embedJpg(image.bytes)) }
    catch (error) { throw new Error(`Cannot embed "${image.label}" in the report.`, { cause: error }) }
  }
  const assets: pages.ReportAssets = {
    generatedAt: options.generatedAt,
    hero: options.hero ? await embed(options.hero) : undefined,
    logo: options.logo ? await embed(options.logo) : undefined,
    floors: [], photos: [],
  }
  for (const floor of options.floors ?? []) assets.floors.push({ label: floor.label, image: await embed(floor) })
  for (const photo of options.photos ?? []) assets.photos.push({ label: photo.label, caption: photo.caption, image: await embed(photo) })

  const flow = new Flow(canvas, data.address || 'Property address not recorded')
  const { context } = options
  pages.cover(flow, data, context, assets)
  pages.overview(flow, context)
  pages.property(flow, data)
  pages.envelope(flow, data, context)
  pages.hvac(flow, data, context)
  pages.testing(flow, data, context)
  pages.utilities(flow, context)
  pages.floorplans(flow, context, assets)
  pages.gallery(flow, assets)
  pages.notes(flow, data)
  pages.appendix(flow, data)
  flow.finish()
  return pdf.save()
}
