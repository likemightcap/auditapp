import { createAuditJob } from '../../src/domain/audit/model'
import { answered } from '../../src/domain/audit/fields'
import { IndexedDbAuditRepository } from '../../src/repositories/IndexedDbAuditRepository'
import { createAtticAssembly } from '../../src/audit-shell/envelope/atticModel'
import { newHvac } from '../../src/audit-shell/mechanical/mechanicalModel'
import type { MapEntity, Project } from '../../src/types'

// A populated synthetic home: four levels, garage, bay window, zones and envelope records.
export const demoHouseId = 'demo-house'
let serial = 0
const entity = (type: MapEntity['type'], x: number, y: number, width: number, height: number,
  label = '', metadata: MapEntity['metadata'] = {}, rotation = 0): MapEntity =>
  ({ id: `demo-${++serial}`, type, x, y, width, height, rotation, label, metadata })
const room = (x: number, y: number, w: number, h: number, label = '', metadata: MapEntity['metadata'] = {}) =>
  entity('rectangle', x, y, w, h, label, { ceilingType: 'standard', standardHeightFt: 8, ...metadata })
const opening = (type: 'window' | 'door', edge: 'top' | 'bottom' | 'left' | 'right', x: number, y: number,
  w = 3, h = 5, metadata: MapEntity['metadata'] = {}) =>
  entity(type, x, y, w, h, '', { edge, ...metadata }, { top: 0, right: 90, bottom: 180, left: 270 }[edge])

export function demoProject(): Project {
  serial = 0
  const level = (id: string, name: string, floorPreset: NonNullable<Project['floors'][number]['floorPreset']>,
    entities: MapEntity[], unconditioned = false) => ({ id, name, floorPreset, unconditioned, entities, wallPoints: [], wallSegments: [] })
  const dining = room(36, 0, 13, 32)
  return {
    projectId: 'demo-house-layout', projectName: 'Demo house', address: '', orientation: 'NW', averageCeilingHeightFt: 8,
    activeFloorId: 'second', metadata: {},
    floors: [
      level('basement', 'BASEMENT', 'BASEMENT_CRAWLSPACE', [room(0, 0, 29, 17, 'BASEMENT'), room(22, 17, 7, 11, 'BASEMENT'), room(29, 0, 7, 30, 'BASEMENT'), room(36, 0, 13, 32, 'BASEMENT'),
        entity('heater', 6, 8, 2, 2), entity('dhw', 10, 8, 2, 2)]),
      level('first', '1ST FLOOR', 'FIRST_FLOOR', [room(0, 0, 29, 17), room(22, 17, 7, 11), room(29, 0, 7, 30), dining,
        room(0, 17, 22, 23, 'GARAGE', { unconditioned: true }),
        room(38, 32, 9, 4, '', { shapeType: 'bumpout', bumpOutFlats: 3, hostRectId: dining.id, hostEdge: 'bottom',
          bumpOutCornerInset: 2, bumpOutRise: 4, bumpOutCrownWidth: 5, bumpOutAngleBias: 0 }),
        opening('window', 'top', 5, 0, 6), opening('window', 'top', 18, 0), opening('window', 'top', 43, 0),
        opening('window', 'right', 49, 8), opening('window', 'right', 49, 22, 6), opening('window', 'left', 0, 6),
        opening('door', 'bottom', 32, 30, 3, 7, { doorKind: 'single', doorType: 'wood' }),
        opening('door', 'top', 30.5, 0, 6, 7, { doorKind: 'sliding' }),
        entity('stairs', 24, 5, 3, 10), entity('condenser', 52, 6, 2, 2)]),
      level('second', '2ND FLOOR', 'SECOND_FLOOR', [room(0, 0, 29, 28), room(29, 0, 7, 30), room(36, 0, 13, 32),
        room(0, 14, 22, 3, 'OPEN SPACE', { unconditioned: true }),
        opening('window', 'top', 5, 0, 6), opening('window', 'top', 24, 0), opening('window', 'top', 43, 0),
        opening('window', 'left', 0, 5), opening('window', 'left', 0, 21, 4, 4), opening('window', 'bottom', 26, 28),
        opening('window', 'bottom', 32, 30), opening('window', 'bottom', 40, 32), opening('window', 'bottom', 45, 32),
        opening('window', 'right', 49, 5), opening('window', 'right', 49, 19, 6, 8)]),
      level('attic', 'ATTIC', 'ATTIC', [room(0, 0, 29, 28, 'FLAT'), room(29, 0, 7, 30, 'FLAT'), room(36, 0, 13, 32, 'FLAT'),
        entity('atticHatch', 32, 10, 2, 3)], true),
    ],
  }
}

export async function seedDemoHouse(id = demoHouseId) {
  if (location.origin !== 'http://127.0.0.1:5193') throw new Error('Demo fixtures require the isolated preview origin.')
  const repository = new IndexedDbAuditRepository()
  try {
    const old = await repository.get(id)
    if (old) await repository.delete(id, old.revision)
    const job = createAuditJob()
    job.id = id
    job.property.addressLine1 = answered('48 Sample Lane')
    job.property.city = answered('Princeton'); job.property.state = answered('NJ'); job.property.postalCode = answered('08540')
    job.customer.owners = [{ id: `${id}-owner`, name: answered('Sample Homeowner') }]
    job.customer.contacts = [
      { id: `${id}-phone`, kind: answered('phone'), primary: answered(true), value: answered('6095550100'), name: { state: 'unanswered' } },
      { id: `${id}-email`, kind: answered('email'), primary: answered(true), value: answered('sample@example.com'), name: { state: 'unanswered' } },
    ]
    job.auditMetadata.auditor = answered('Demo auditor'); job.auditMetadata.auditDate = answered('2026-11-17')
    job.building.yearBuilt = answered(1998)
    job.household.occupants = answered(3); job.household.bedrooms = answered(4); job.household.bathrooms = answered(2.5)
    const flat = createAtticAssembly(job, 'FLAT')
    flat.area = answered({ kind: 'exact', value: 1000, unit: 'sq_ft' })
    flat.framing.nominalSize = answered('two_by_eight')
    flat.framing.spacing = answered({ kind: 'exact', value: 16, unit: 'in' })
    flat.insulation[0].material = answered('fiberglass_batt')
    flat.insulation[0].thickness = answered({ kind: 'exact', value: 6, unit: 'in' })
    flat.insulation[0].rValue = answered({ kind: 'exact', value: 19, unit: 'r_value' })
    job.hvacZones = [
      { id: `${id}-z1`, spaces: [], heatingLoadPercent: { state: 'unanswered' }, coolingLoadPercent: { state: 'unanswered' }, notes: { state: 'unanswered' } },
      { id: `${id}-z2`, spaces: [], heatingLoadPercent: { state: 'unanswered' }, coolingLoadPercent: { state: 'unanswered' }, notes: { state: 'unanswered' } },
    ]
    const project = demoProject()
    for (const floor of project.floors) for (const item of floor.entities) {
      if (item.type !== 'rectangle' || item.metadata.unconditioned || floor.unconditioned) continue
      job.hvacZones[floor.id === 'second' ? 1 : 0].spaces.push({ floorId: floor.id, objectId: item.id })
    }
    const system = newHvac('heating')
    system.type = answered('furnace_ac'); system.category = answered('heating_cooling')
    system.hvacZoneId = answered(`${id}-z1`)
    system.heating.fuel = answered('natural_gas')
    system.equipmentLocation = answered('basement')
    system.heating.afue = answered({ kind: 'exact', value: 95, unit: 'percent' })
    job.hvacSystems.push(system)
    await repository.create(job)
    await repository.saveLayout(id, null, project)
    return id
  } finally { repository.close() }
}
