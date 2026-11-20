import { atticSchema, createAuditJob } from '../../src/domain/audit/model'
import { answered } from '../../src/domain/audit/fields'
import { IndexedDbAuditRepository } from '../../src/repositories/IndexedDbAuditRepository'
import { readJobMeasurements } from '../../src/measurements/MeasurementBridge'
import { workspacePreferenceKey } from '../../src/audit-shell/workspacePreference'

const ids = ['phase7a-browser-a', 'phase7a-browser-b'] as const
function repository() {
  if (location.origin !== 'http://127.0.0.1:5193') throw new Error('Attic browser fixtures require the isolated origin.')
  return new IndexedDbAuditRepository()
}
export async function seedAtticJobs() {
  const repo = repository()
  try {
    for (const [index, id] of ids.entries()) {
      localStorage.removeItem(workspacePreferenceKey(id))
      const current = await repo.get(id)
      if (current) await repo.delete(id, current.revision)
      const job = createAuditJob()
      job.id = id
      job.customer.owners = [{ id: `${id}-owner`, name: answered(`Synthetic Attic Customer ${index}`) }]
      job.property.addressLine1 = answered(`${300 + index} Insulation Lane`)
      if (index) {
        job.envelope.attics = ['North', 'South'].map((name, position) => ({
          ...atticSchema.create(), id: `${id}-attic-${position}`, name: answered(name),
        }))
      }
      await repo.create(job)
      if (index) continue
      await repo.saveLayout(id, null, {
        projectId: `${id}-project`, projectName: 'Synthetic attic layout', address: '', orientation: 'S',
        activeFloorId: 'attic', averageCeilingHeightFt: 8, metadata: {},
        floors: [{ id: 'attic', name: 'ATTIC', floorPreset: 'ATTIC', unconditioned: true,
          entities: [
            { id: 'flat', type: 'rectangle', x: 0, y: 0, width: 30, height: 30, rotation: 0, label: 'FLAT', metadata: {} },
            { id: 'storage', type: 'rectangle', x: 0, y: 0, width: 10, height: 10, rotation: 0, label: 'STORAGE SPACE', metadata: {} },
            { id: 'flat-two', type: 'rectangle', x: 100, y: 0, width: 10, height: 20, rotation: 0, label: 'FLAT', metadata: {} },
            { id: 'slope', type: 'rectangle', x: 40, y: 0, width: 10, height: 25, rotation: 0, label: 'SLOPE', metadata: {} },
            { id: 'vault', type: 'rectangle', x: 60, y: 0, width: 7, height: 25, rotation: 0, label: 'VAULT', metadata: {} },
          ], wallPoints: [], wallSegments: [] },
          { id: 'main-floor', name: '1ST FLOOR', floorPreset: 'FIRST_FLOOR', unconditioned: false,
            entities: [{ id: 'knee', type: 'rectangle', x: 0, y: 0, width: 10, height: 5, rotation: 0,
              label: 'Kneewall', metadata: {} }], wallPoints: [], wallSegments: [] }],
      })
    }
  } finally { repo.close() }
}
export async function atticRecord(id: string) {
  const repo = repository()
  try { return { job: await repo.get(id), measurements: await readJobMeasurements(repo, id) } }
  finally { repo.close() }
}
export async function changeAtticLayout(id: string, width: number) {
  const repo = repository()
  try {
    const layout = await repo.getLayout(id)
    if (!layout) throw new Error('Fixture layout missing.')
    const flat = layout.project.floors[0].entities[0]
    if (flat.type !== 'rectangle') throw new Error('Fixture is not a rectangle.')
    flat.width = width
    await repo.saveLayout(id, layout, layout.project)
  } finally { repo.close() }
}
export async function cleanupAtticJobs() {
  const repo = repository()
  try {
    for (const id of ids) {
      const job = await repo.get(id)
      if (job) await repo.delete(id, job.revision)
    }
  } finally { repo.close() }
}
