import { zoneOverlays, type ZoneOverlay } from '../domain/hvac/zones'
import { IndexedDbAuditRepository } from '../repositories/IndexedDbAuditRepository'
import { parseMapRoute } from '../layout/navigation'
import type { Project } from '../types'

// Saved HVAC zones for a floor of the job-linked map in this document; none for the standalone map.
export async function loadMapZoneOverlays(project: Project, floorId: string): Promise<ZoneOverlay[] | undefined> {
  const route = parseMapRoute(window.location.hash)
  if (route.mode !== 'job') return undefined
  const repository = new IndexedDbAuditRepository()
  try {
    const job = await repository.get(route.jobId)
    return job ? zoneOverlays(job.hvacZones, project, floorId) : undefined
  } catch (error) {
    console.warn('HVAC zones could not be added to the export.', error)
    return undefined
  } finally { repository.close() }
}
