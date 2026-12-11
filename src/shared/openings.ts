import { catalogs } from '../domain/options/catalogs.ts'
import type { MapEntity, Project } from '../types.ts'

// Opening properties live on each Home Layout entity's metadata and use the audit's own option codes, so a
// window or door placed in the layout maps directly onto the Envelope window and door types.
export const DEFAULT_WINDOW_GLAZING = 'double'
export const DEFAULT_WINDOW_FRAME = 'vinyl'
// A sliding glass door is always a glass patio door with mostly-glass coverage.
export const SLIDING_DOOR_TYPE = 'glass'
export const SLIDING_DOOR_GLASS_COVERAGE = 'mostly_glass'

export interface OptionChoice { code: string; label: string }
export const glazingChoices: readonly OptionChoice[] = catalogs.glazingTypes
export const frameChoices: readonly OptionChoice[] = catalogs.frameTypes
export const doorTypeChoices: readonly OptionChoice[] = catalogs.doorTypes
export const glassCoverageChoices: readonly OptionChoice[] = catalogs.glassCoverage

const valid = (choices: readonly OptionChoice[], value: unknown): string | undefined =>
  typeof value === 'string' && choices.some(choice => choice.code === value) ? value : undefined
export const labelFor = (choices: readonly OptionChoice[], code: string | undefined) =>
  choices.find(choice => choice.code === code)?.label

export const normalizeGlazing = (value: unknown) => valid(glazingChoices, value) ?? DEFAULT_WINDOW_GLAZING
export const normalizeFrame = (value: unknown) => valid(frameChoices, value) ?? DEFAULT_WINDOW_FRAME

// Windows placed before these properties existed carry no metadata and count as the initial defaults.
export const windowGlazing = (entity: MapEntity) => normalizeGlazing(entity.metadata.windowGlazing)
export const windowFrame = (entity: MapEntity) => normalizeFrame(entity.metadata.windowFrame)
export const windowDefaults = (project: Pick<Project, 'metadata'>) => ({
  glazing: normalizeGlazing(project.metadata.windowDefaultGlazing),
  frame: normalizeFrame(project.metadata.windowDefaultFrame),
})

export const isSlidingDoorEntity = (entity: MapEntity) =>
  entity.type === 'door' && String(entity.metadata.doorKind ?? '').toLowerCase() === 'sliding'
export const doorType = (entity: MapEntity): string | undefined =>
  isSlidingDoorEntity(entity) ? SLIDING_DOOR_TYPE : valid(doorTypeChoices, entity.metadata.doorType)
export const doorGlassCoverage = (entity: MapEntity): string | undefined =>
  isSlidingDoorEntity(entity) ? SLIDING_DOOR_GLASS_COVERAGE : valid(glassCoverageChoices, entity.metadata.doorGlassCoverage)

export interface OpeningRef { floorId: string; objectId: string }
export interface WindowGroup { key: string; glazing: string; frame: string; count: number; objects: OpeningRef[] }
export interface DoorGroup { key: string; type: string | undefined; glassCoverage: string | undefined; count: number; objects: OpeningRef[] }

// Windows with the same glazing and frame share one Window Type, in the order they first appear on the map.
export function windowGroups(project: Pick<Project, 'floors'>): WindowGroup[] {
  const groups = new Map<string, WindowGroup>()
  for (const floor of project.floors) for (const entity of floor.entities) {
    if (entity.type !== 'window') continue
    const glazing = windowGlazing(entity), frame = windowFrame(entity)
    const key = `${glazing}/${frame}`
    const group = groups.get(key) ?? { key, glazing, frame, count: 0, objects: [] }
    group.count += 1
    group.objects.push({ floorId: floor.id, objectId: entity.id })
    groups.set(key, group)
  }
  return [...groups.values()]
}
export function doorGroups(project: Pick<Project, 'floors'>): DoorGroup[] {
  const groups = new Map<string, DoorGroup>()
  for (const floor of project.floors) for (const entity of floor.entities) {
    if (entity.type !== 'door') continue
    const type = doorType(entity), glassCoverage = doorGlassCoverage(entity)
    const key = `${type ?? 'unset'}/${glassCoverage ?? 'unset'}`
    const group = groups.get(key) ?? { key, type, glassCoverage, count: 0, objects: [] }
    group.count += 1
    group.objects.push({ floorId: floor.id, objectId: entity.id })
    groups.set(key, group)
  }
  return [...groups.values()]
}
