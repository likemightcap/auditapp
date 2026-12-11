import type { AuditReportSource } from '../../repositories/AuditReportSource'
import { extractMapMeasurements } from '../../measurements/MapDataAdapter'
import { FloorSceneClient } from '../../layout-export/renderClient'
import type { ProjectFrame } from '../../layout-export/projectFrame'
import { previewStyle } from '../layout-preview/previewRenderer'
import { zoneOverlays } from '../../domain/hvac/zones'
import { auditSections } from '../routes'
import { normalizeReport, reportLabel } from './reportData'
import { loadReportFonts } from './reportFonts'
import { buildContext } from './report/metrics'
import { renderReport, reportTheme, type ReportImage } from './reportPdf'

export interface ReportManifest {
  id: string
  jobId: string
  generatedAt: string
  auditRevision: number
  layoutRevision: number | null
  measurementRevision: number | null
  theme: { id: string; version: number }
  formatVersion: 1
  status: 'generated'
  photos: { assignmentId: string; assetId: string }[]
}
export interface ReportArtifact { manifest: ReportManifest; file: Blob; filename: string }

export function reportFilename(address: string, date: string) {
  const base = address.normalize('NFC').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '').slice(0, 100)
  return `Home-Audit_${base || 'Property'}_${date.slice(0, 10)}.pdf`
}

async function pngImage(blob: Blob, max: number) {
  const url = URL.createObjectURL(blob)
  try {
    const image = new Image()
    image.src = url
    await image.decode()
    const scale = blob.type === 'image/svg+xml' ? max / Math.max(image.naturalWidth, image.naturalHeight) :
      Math.min(1, max / Math.max(image.naturalWidth, image.naturalHeight))
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(image.naturalWidth * scale)
    canvas.height = Math.round(image.naturalHeight * scale)
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('Image rendering is unavailable.')
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height)
    const png = await new Promise<Blob>((resolve, reject) => canvas.toBlob(result =>
      result ? resolve(result) : reject(new Error('Image encoding failed.')), 'image/png'))
    return new Uint8Array(await png.arrayBuffer())
  } finally { URL.revokeObjectURL(url) }
}

export async function generateReport(source: AuditReportSource, selected: ReadonlySet<string>): Promise<ReportArtifact> {
  const { job, layout, settings } = source
  const included = source.photos.filter(photo => selected.has(photo.assignment.id))
  if (included.length !== selected.size) throw new Error('A selected photo is no longer available. Recheck the photo selection before generating.')
  const generatedAt = new Date().toISOString()
  const manifest: ReportManifest = {
    id: crypto.randomUUID(), jobId: job.id, generatedAt, auditRevision: job.revision,
    layoutRevision: layout?.revision ?? null, measurementRevision: settings?.revision ?? null,
    theme: { id: reportTheme.id, version: reportTheme.version }, formatVersion: 1, status: 'generated',
    photos: included.map(({ assignment, asset }) => ({ assignmentId: assignment.id, assetId: asset.id })),
  }
  const data = normalizeReport(job, layout ? extractMapMeasurements(layout) : null, layout?.project.floors, settings)
  const photos: ReportImage[] = []
  for (const { asset, assignment, image } of included) {
    const section = auditSections.find(item => item.id === assignment.section)?.title
    const subsection = assignment.subsectionId?.startsWith('floor:')
      ? layout?.project.floors.find(floor => floor.id === assignment.subsectionId?.slice(6))?.name
      : assignment.subsectionId && reportLabel(assignment.subsectionId)
    try {
      const record = assignment.recordId && (data.recordTitles.get(assignment.recordId) ?? 'Assessment record unavailable')
      photos.push({ label: asset.filename, caption: [section, subsection, record].filter(Boolean).join(' / '),
        format: 'png', bytes: await pngImage(image, 2200) })
    } catch (cause) { throw new Error(`Selected photo "${asset.filename}" cannot be read. Unselect or replace it before making the report.`, { cause }) }
  }
  const floors: ReportImage[] = []
  if (layout?.project.floors.length) {
    const renderer = new FloorSceneClient('./audit.html')
    let frame: ProjectFrame | undefined
    try {
      for (const floor of layout.project.floors) {
        try {
          const result = await renderer.render(layout.project, floor.id, previewStyle, frame, zoneOverlays(job.hvacZones, layout.project, floor.id))
          frame = result.frame
          floors.push({ label: floor.name, format: 'png', bytes: await pngImage(result.image, 2400) })
        } catch (cause) { throw new Error(`Saved floor "${floor.name}" could not be rendered. No report was generated.`, { cause }) }
      }
    } finally { renderer.close() }
  }
  const bytes = await renderReport(data, {
    generatedAt, floors, photos, hero: photos[0], fonts: await loadReportFonts(),
    context: buildContext(job, layout, new Date(generatedAt)),
  })
  return { manifest, filename: reportFilename(data.address, generatedAt), file: new Blob([new Uint8Array(bytes)], { type: 'application/pdf' }) }
}
