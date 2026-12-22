import type { MapEntity, ToolId, FloorData, Project } from '../types'
import { inferFloorPresetFromName } from '../constants/floors.ts'
import { windowDefaults } from '../shared/openings.ts'
import { isStair } from '../utils/paths.ts'
import { createEntityFromTool } from '../state/editorReducer.ts'
export type Settings = Record<string, MapEntity>
export const roomTool = (t: ToolId) => t === 'rectangle' || t === 'line' || t === 'bumpout'
export function defaults(t: ToolId, f: FloorData, p: Project) {
  const e = createEntityFromTool(
    roomTool(t) ? 'rectangle' : t === 'select' || t === 'wall' ? 'line' : t,
    0,
    0,
  )
  if (roomTool(t)) {
    const level = f?.floorPreset ?? inferFloorPresetFromName(f?.name ?? '')
    const attic = level === 'ATTIC',
      base = level === 'BASEMENT_CRAWLSPACE'
    e.label = attic ? 'Flat' : base ? 'Basement' : ''
    e.metadata = {
      color: attic || (base && f.unconditioned) ? 'RED' : 'BLUE',
      unconditioned: false,
      standardHeightFt: 8,
      lowHeightFt: 8,
      highHeightFt: 12,
      ceilingType: 'standard',
    }
  }
  if (t === 'text') e.label = ''
  if (t === 'pencil') e.metadata = { ink: '#153e34', weight: 0.16 }
  if (t === 'window') {
    const w = windowDefaults(p)
    e.width = Number(p.metadata.windowDefaultWidthFt) || 3
    e.height = Number(p.metadata.windowDefaultHeightFt) || 4
    e.metadata = { windowFrame: w.frame, windowGlazing: w.glazing }
  }
  if (t === 'door') return changeDoor(e, String(p.metadata.doorDefaultType || 'single'))
  return e
}
export const doorKinds = {
  single: 'Regular',
  double: 'Double',
  sliding: 'Sliding glass',
  bilco: 'Cellar door',
  knee: 'Knee wall hatch',
}
export function changeDoor(e: MapEntity, kind: string): MapEntity {
  const metadata: MapEntity['metadata'] = { ...e.metadata, doorKind: kind, mirrored: false, flipped: false }
  if (e.metadata.doorKind === 'sliding') {
    delete metadata.doorGlassCoverage
    delete metadata.doorType
  }
  if (kind === 'sliding') Object.assign(metadata, { doorGlassCoverage: 'mostly_glass', doorType: 'glass' })
  return {
    ...e,
    width: kind === 'knee' ? 2 : kind === 'single' ? 3 : kind === 'bilco' ? 4 : 6,
    height: kind === 'knee' ? 3 : 7,
    metadata,
  }
}
export function configure(e: MapEntity, d: MapEntity) {
  if (e.type === 'rectangle') return { ...e, label: d.label, metadata: { ...e.metadata, ...d.metadata } }
  if (isStair(e.type) || e.type === 'window' || e.type === 'door' || e.type === 'skylight')
    return { ...e, width: d.width, height: d.height, metadata: { ...e.metadata, ...d.metadata } }
  return e
}
