import { useCallback, useEffect, useRef, useState } from 'react'
import type { AuditRepository } from '../../repositories/AuditRepository'
import { readJobMeasurements } from '../../measurements/MeasurementBridge'
import type { MapMeasurements, MeasurementRepository } from '../../measurements/model'

export type BuildingLayoutState = { status: 'loading' } | { status: 'error'; error: unknown } |
  { status: 'ready'; map: MapMeasurements | null; measurements: Awaited<ReturnType<typeof readJobMeasurements>> }

function supportsMeasurements(repository: AuditRepository): repository is AuditRepository & MeasurementRepository {
  return 'getMeasurementContext' in repository && typeof repository.getMeasurementContext === 'function' &&
    'saveMeasurementSettings' in repository && typeof repository.saveMeasurementSettings === 'function'
}

export function useBuildingLayout(repository: AuditRepository, jobId: string) {
  const [result, setResult] = useState<{ jobId: string; state: BuildingLayoutState }>({ jobId, state: { status: 'loading' } })
  const epoch = useRef({ version: 0 })
  const refresh = useCallback(async () => {
    const request = ++epoch.current.version
    setResult({ jobId, state: { status: 'loading' } })
    try {
      if (!supportsMeasurements(repository)) throw new Error('This repository does not support saved Layout measurements.')
      const data = await readJobMeasurements(repository, jobId)
      if (data.jobId !== jobId || data.map && data.map.source.jobId !== jobId) throw new Error('Layout measurements do not belong to this audit.')
      if (request === epoch.current.version) setResult({ jobId, state: { status: 'ready', map: data.map, measurements: data } })
    } catch (error) {
      if (request === epoch.current.version) setResult({ jobId, state: { status: 'error', error } })
    }
  }, [repository, jobId])
  useEffect(() => {
    const requests = epoch.current
    const reload = () => { void refresh() }
    const visible = () => { if (document.visibilityState === 'visible') reload() }
    const restored = (event: PageTransitionEvent) => { if (event.persisted) reload() }
    reload()
    window.addEventListener('focus', reload)
    window.addEventListener('pageshow', restored)
    document.addEventListener('visibilitychange', visible)
    return () => {
      ++requests.version
      window.removeEventListener('focus', reload)
      window.removeEventListener('pageshow', restored)
      document.removeEventListener('visibilitychange', visible)
    }
  }, [refresh])
  return { state: result.jobId === jobId ? result.state : { status: 'loading' as const }, refresh }
}
