import { createAuditJob, hvacZoneSchema } from '../domain/audit/model'
import { zoneOverlays } from '../domain/hvac/zones'
import { IndexedDbAuditRepository } from '../repositories/IndexedDbAuditRepository'
import { parseMapRoute } from '../layout/navigation'
import type { Project } from '../types'

// A standalone map owns its zones. In a linked layout the audit is the authority.
export function standaloneJob(raw: unknown) {
  const job = createAuditJob()
  if (typeof raw === 'string') {
    try {
      job.hvacZones = JSON.parse(raw).map((z: unknown) => hvacZoneSchema.parse(z))
    } catch {
      return null
    }
  }
  return job
}

async function savedZones(project: Project) {
  const route = parseMapRoute(window.location.hash)
  if (route.mode !== 'job') {
    const raw = project.metadata.standaloneZones
    return raw ? standaloneJob(raw)?.hvacZones : undefined
  }
  const repository = new IndexedDbAuditRepository()
  try {
    return (await repository.get(route.jobId))?.hvacZones
  } catch (error) {
    console.warn('HVAC zones could not be added to the export.', error)
    return undefined
  } finally { repository.close() }
}

export async function loadMapZoneOverlays(project: Project, floorId: string) {
  const zones = await savedZones(project)
  if (!zones?.length) return undefined
  // Equipment can be assigned even when no room on this floor belongs to the zone.
  return { zones: zoneOverlays(zones, project, floorId), zoneIds: zones.map(zone => zone.id) }
}
