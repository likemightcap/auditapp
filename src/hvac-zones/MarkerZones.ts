import { createContext, useContext, useMemo, useState } from 'react'
import { createAuditJob, hvacZoneSchema, type AuditJob } from '../domain/audit/model'
import { IndexedDbAuditRepository } from '../repositories/IndexedDbAuditRepository'
import { useEditor } from '../state/EditorContext'

// A standalone map owns its zones. In a linked layout the audit is the authority.
function standaloneJob(raw: unknown) {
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
export function useZoneSource() {
  const { state, dispatch, integration } = useEditor()
  const [audit, setJob] = useState<AuditJob | null>(null)
  const [focusRequest, requestFocus] = useState<{ zoneId: string | null } | null>(null)
  const [previewZone, setPreviewZone] = useState<number | null>(null)
  const raw = state.project.metadata.standaloneZones
  const local = useMemo(() => (integration ? null : standaloneJob(raw)), [integration, raw])
  const job = integration ? audit : local
  async function createZone() {
    if (!job) throw new Error('Zones unavailable.')
    const zone = hvacZoneSchema.create()
    if (integration) {
      const repo = new IndexedDbAuditRepository()
      try {
        const latest = await repo.get(integration.jobId)
        if (!latest) throw new Error('Job unavailable.')
        latest.hvacZones.push(zone)
        setJob(await repo.save(latest))
      } finally {
        repo.close()
      }
    } else
      dispatch({
        type: 'SET_ZONE_LINKS',
        assignments: [],
        standaloneZones: JSON.stringify([...job.hvacZones, zone]),
      })
    return zone.id
  }
  return { job, setJob, createZone, focusRequest, requestFocus, previewZone, setPreviewZone }
}
export const MarkerZones = createContext<ReturnType<typeof useZoneSource> | null>(null)
export const useMarkerZones = () => useContext(MarkerZones)
