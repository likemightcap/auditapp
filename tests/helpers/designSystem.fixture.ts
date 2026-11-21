import { createAuditJob } from '../../src/domain/audit/model'
import { answered } from '../../src/domain/audit/fields'
import { IndexedDbAuditRepository } from '../../src/repositories/IndexedDbAuditRepository'
import { newHvac } from '../../src/audit-shell/mechanical/mechanicalModel'
import { createAtticAssembly } from '../../src/audit-shell/envelope/atticModel'
import type { Project } from '../../src/types'

export const designJobId = 'phase8b-design-prototype'
export const rolloutJobId = 'phase8b-rollout-prototype'
export async function seedDesignPrototype(jobId = designJobId) {
  if (location.origin !== 'http://127.0.0.1:5193') throw new Error('Design fixtures require the isolated preview origin.')
  const repository = new IndexedDbAuditRepository()
  try {
    if (await repository.get(jobId)) return jobId
    const job = createAuditJob()
    job.id = jobId
    job.property.addressLine1 = answered('100 Example Street')
    job.property.city = answered('Princeton')
    job.property.state = answered('NJ')
    job.property.postalCode = answered('08540')
    job.customer.owners = [{ id: 'phase8b-design-owner', name: answered('Development-only sample customer') }]
    job.auditMetadata.auditor = answered('Demo auditor')
    job.auditMetadata.auditDate = answered('2026-11-17')
    job.building.yearBuilt = answered(2012)
    job.building.floorsAboveGrade = answered(2)
    const system = newHvac('heating')
    system.type = answered('furnace_ac')
    system.category = answered('heating_cooling')
    system.heating.fuel = answered('natural_gas')
    system.equipmentLocation = answered('basement')
    system.condition = answered('fair')
    system.heating.inputCapacity = answered({ kind: 'exact', value: 60000, unit: 'btu_per_hour' })
    system.heating.outputCapacity = answered({ kind: 'exact', value: 60000, unit: 'btu_per_hour' })
    job.hvacSystems.push(system)
    const ceiling = createAtticAssembly(job, 'FLAT')
    ceiling.area = answered({ kind: 'exact', value: 1886, unit: 'sq_ft' })
    ceiling.insulation[0].material = answered('cellulose')
    ceiling.insulation[0].thickness = answered({ kind: 'exact', value: 12, unit: 'in' })
    ceiling.insulation[0].rValue = answered({ kind: 'exact', value: 38, unit: 'r_value' })
    job.notes.general = answered('Development-only Phase 8B visual fixture. Not a real audit.')
    await repository.create(job)
    const project: Project = {
      projectId: 'phase8b-prototype-layout', projectName: 'Development-only visual fixture', address: '',
      orientation: 'S', averageCeilingHeightFt: 9, activeFloorId: 'first', metadata: {},
      floors: [{ id: 'first', name: '1ST FLOOR', floorPreset: 'FIRST_FLOOR', entities: [
        { id: 'prototype-footprint', type: 'rectangle', x: 0, y: 0, width: 46, height: 41, rotation: 0, label: '',
          metadata: { ceilingType: 'standard', standardHeightFt: 9 } },
      ], wallPoints: [], wallSegments: [] }],
    }
    if (jobId === rolloutJobId) project.floors.push({
      id: 'attic', name: 'ATTIC', floorPreset: 'ATTIC', unconditioned: true,
      entities: [{ id: 'prototype-flat', type: 'rectangle', x: 0, y: 0, width: 46, height: 41,
        rotation: 0, label: 'FLAT', metadata: {} }], wallPoints: [], wallSegments: [],
    })
    await repository.saveLayout(job.id, null, project)
    return job.id
  } finally { repository.close() }
}
