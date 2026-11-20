import { createAuditJob } from '../../src/domain/audit/model'
import { answered } from '../../src/domain/audit/fields'
import { IndexedDbAuditRepository } from '../../src/repositories/IndexedDbAuditRepository'
import { readJobMeasurements } from '../../src/measurements/MeasurementBridge'
import type { Project } from '../../src/types'
import { workspacePreferenceKey } from '../../src/audit-shell/workspacePreference'

export const buildingTestJobs = ['phase6-browser-a', 'phase6-browser-b', 'phase6-browser-none',
  'phase6-browser-empty', 'phase6-browser-zero', 'phase6-browser-invalid', 'phase6-browser-derived'] as const
function repository() {
  if (location.origin !== 'http://127.0.0.1:5193') throw new Error('Building browser checks require the isolated origin on port 5193.')
  return new IndexedDbAuditRepository()
}
export async function seedBuildingJobs() {
  const repo = repository()
  try {
    for (const [index, id] of buildingTestJobs.entries()) {
      localStorage.removeItem(workspacePreferenceKey(id))
      const current = await repo.get(id)
      if (current) await repo.delete(id, current.revision)
      const job = createAuditJob()
      job.id = id
      job.customer.owners = [{ id: `${id}-owner`, name: answered(`Synthetic Building Customer ${index + 1}`) }]
      job.property.addressLine1 = answered(`${200 + index} Building Avenue`)
      job.property.city = answered('Princeton'); job.property.state = answered('nj')
      await repo.create(job)
      if (id.endsWith('none')) continue
      const project: Project = {
        projectId: `${id}-project`, projectName: 'Synthetic Building', address: '', orientation: 'S',
        averageCeilingHeightFt: 8, activeFloorId: 'first', metadata: {},
        floors: [{ id: 'first', name: '1ST FLOOR', floorPreset: 'FIRST_FLOOR', unconditioned: id.endsWith('zero'),
          entities: id.endsWith('empty') ? [] : [{ id: `${id}-rectangle`, type: 'rectangle', x: 0, y: 0,
            width: id.endsWith('invalid') ? -30 : index === 1 ? 20 : 30, height: 40, rotation: 0, label: '',
            metadata: { ceilingType: 'standard', standardHeightFt: 8 } }], wallPoints: [], wallSegments: [] }],
      }
      if (id.endsWith('derived')) {
        const rectangle = project.floors[0].entities[0]
        if (!rectangle) throw new Error('Missing fixture rectangle.')
        const shape = (key: string, x: number, width: number, label = '', unconditioned = false) => ({
          ...rectangle, id: key, x, y: 0, width, height: 20, label,
          metadata: { ceilingType: 'standard' as const, standardHeightFt: 8, unconditioned },
        })
        project.orientation = 'NE'
        project.floors = [
          { ...project.floors[0], id: 'foundation', floorPreset: 'BASEMENT_CRAWLSPACE', entities: [
            shape('basement', 0, 20, 'BASEMENT'), shape('crawlspace', 20, 10, 'CRAWLSPACE', true), shape('slab', 30, 10, 'SLAB', true)] },
          { ...project.floors[0], entities: [shape('house', 0, 40), shape('garage', 40, 20, 'GARAGE', true)] },
          { ...project.floors[0], id: 'second', floorPreset: 'SECOND_FLOOR', entities: [shape('upper', 0, 50)] },
        ]
      }
      await repo.saveLayout(id, null, project)
    }
  } finally { repo.close() }
}
export async function readBuildingJob(id: string) {
  const repo = repository()
  try {
    return { job: await repo.get(id), layout: await repo.getLayout(id), measurements: await readJobMeasurements(repo, id) }
  } finally { repo.close() }
}
export async function changeBuildingLayout(id: string, width: number, floorPreset?: string) {
  const repo = repository()
  try {
    const layout = await repo.getLayout(id)
    if (!layout) throw new Error('Fixture layout is missing.')
    const rectangle = (floorPreset ? layout.project.floors.find(floor => floor.floorPreset === floorPreset) : layout.project.floors[0])?.entities[0]
    if (rectangle?.type !== 'rectangle') throw new Error('Fixture rectangle is missing.')
    rectangle.width = width
    return await repo.saveLayout(id, layout, layout.project)
  } finally { repo.close() }
}
export async function changeBuildingCeiling(id: string, height: number) {
  const repo = repository()
  try {
    const layout = await repo.getLayout(id)
    if (!layout) throw new Error('Missing fixture layout.')
    for (const floor of layout.project.floors) for (const entity of floor.entities) {
      if (entity.type === 'rectangle') entity.metadata.standardHeightFt = height
    }
    await repo.saveLayout(id, layout, layout.project)
  } finally { repo.close() }
}
export async function changeBuildingYear(id: string, year: number) {
  const repo = repository()
  try {
    const job = await repo.get(id)
    if (!job) throw new Error('Fixture job is missing.')
    job.building.yearBuilt = answered(year)
    await repo.save(job)
  } finally { repo.close() }
}
export async function cleanupBuildingJobs() {
  const repo = repository()
  try {
    for (const id of buildingTestJobs) {
      const job = await repo.get(id)
      if (job) await repo.delete(id, job.revision)
    }
  } finally { repo.close() }
}
let restoreWrite: (() => void) | null = null
export function failBuildingWrites() {
  if (restoreWrite) throw new Error('Failure is already installed.')
  const original = IDBObjectStore.prototype.put
  IDBObjectStore.prototype.put = function (value, key) {
    if (this.name === 'jobs') throw new DOMException('Synthetic quota failure', 'QuotaExceededError')
    return key === undefined ? original.call(this, value) : original.call(this, value, key)
  }
  restoreWrite = () => { IDBObjectStore.prototype.put = original; restoreWrite = null }
}
export function restoreBuildingWrites() {
  if (!restoreWrite) throw new Error('No failure is installed.')
  restoreWrite()
}
let restoreRead: (() => void) | null = null
export function failBuildingMeasurements() {
  if (restoreRead) throw new Error('Failure is already installed.')
  const original = IndexedDbAuditRepository.prototype.getMeasurementContext
  IndexedDbAuditRepository.prototype.getMeasurementContext = async () => { throw new Error('Synthetic layout read failure') }
  restoreRead = () => { IndexedDbAuditRepository.prototype.getMeasurementContext = original; restoreRead = null }
}
export function restoreBuildingMeasurements() {
  if (!restoreRead) throw new Error('No failure is installed.')
  restoreRead()
}
