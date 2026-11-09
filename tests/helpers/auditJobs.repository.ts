import { IndexedDbAuditRepository } from '../../src/repositories/IndexedDbAuditRepository'
import { AuditRepositoryError } from '../../src/repositories/AuditRepository'
import type { AuditRepository, RepositoryErrorCode } from '../../src/repositories/AuditRepository'
import type { AuditJob } from '../../src/domain/audit/model'
import type { MeasurementRepository } from '../../src/measurements/model'

export const databaseName = 'audit-app-audit-records-test-phase2-browser'
export const repository = new IndexedDbAuditRepository({ databaseName })
export const controls: {
  createError: RepositoryErrorCode | null
  listError: RepositoryErrorCode | null
  getError: RepositoryErrorCode | null
  saveError: RepositoryErrorCode | null
  holdSave: boolean
  releaseSave: (() => void) | null
  saves: number
  getReplacementId: string | null
  gets: string[]
  holdCreate: boolean
  releaseCreate: (() => void) | null
  holdGetId: string | null
  releaseGet: (() => void) | null
  creates: number
  attemptIds: string[]
} = { createError: null, listError: null, getError: null, saveError: null, holdSave: false, releaseSave: null, saves: 0, getReplacementId: null, gets: [], holdCreate: false, releaseCreate: null, holdGetId: null, releaseGet: null, creates: 0, attemptIds: [] }

export const testRepository: AuditRepository & MeasurementRepository = {
  async create(job: AuditJob) {
    controls.creates++
    controls.attemptIds.push(job.id)
    if (controls.holdCreate) await new Promise<void>((resolve) => { controls.releaseCreate = resolve })
    if (controls.createError) throw new AuditRepositoryError(controls.createError, 'Isolated test failure')
    return repository.create(job)
  },
  async list() {
    if (controls.listError) throw new AuditRepositoryError(controls.listError, 'Isolated test failure')
    return repository.list()
  },
  async get(id: string) {
    controls.gets.push(id)
    if (controls.holdGetId === id) await new Promise<void>((resolve) => { controls.releaseGet = resolve })
    if (controls.getError) throw new AuditRepositoryError(controls.getError, 'Isolated test failure')
    return repository.get(controls.getReplacementId ?? id)
  },
  async save(job) {
    controls.saves++
    if (controls.holdSave) await new Promise<void>((resolve) => { controls.releaseSave = resolve })
    if (controls.saveError) throw new AuditRepositoryError(controls.saveError, 'Isolated save failure')
    return repository.save(job)
  },
  delete: (id, revision) => repository.delete(id, revision),
  getMeasurementContext: id => repository.getMeasurementContext(id),
  saveMeasurementSettings: (id, expected, settings) => repository.saveMeasurementSettings(id, expected, settings),
  close: () => repository.close(),
}

export async function cleanup() {
  repository.close()
  await new Promise<void>((resolve, reject) => {
    const request = indexedDB.deleteDatabase(databaseName)
    request.onsuccess = () => resolve()
    request.onerror = () => reject(request.error)
    request.onblocked = () => reject(new Error('Close other audit test tabs before cleanup.'))
  })
}
