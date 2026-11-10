import { useCallback, useEffect, useMemo, useReducer, useRef, useSyncExternalStore } from 'react'
import type { AuditRepository } from '../../repositories/AuditRepository'
import type { AtticRepository } from '../../measurements/model'
import { AtticSession } from './AtticSession'

function supportsAttics(repository: AuditRepository): repository is AuditRepository & AtticRepository {
  return 'getMeasurementContext' in repository && typeof repository.getMeasurementContext === 'function' &&
    'saveAtticSnapshot' in repository && typeof repository.saveAtticSnapshot === 'function'
}

const noSession = () => () => {}
export function useAtticSession(repository: AuditRepository, id: string | null, active: boolean, onSaved: () => void) {
  const sessions = useRef(new Map<string, AtticSession>())
  const [, change] = useReducer((value: number) => value + 1, 0)
  const callback = useRef(onSaved)
  callback.current = onSaved
  const session = useMemo(() => {
    if (!id || !supportsAttics(repository)) return null
    let existing = sessions.current.get(id)
    if (!existing) {
      existing = new AtticSession(id, repository, () => { change(); callback.current() })
      sessions.current.set(id, existing)
    }
    return existing
  }, [repository, id])
  const snapshot = useSyncExternalStore(session?.subscribe ?? noSession, session?.getSnapshot ?? (() => null))
  const refresh = useCallback(() => { if (active && session) void session.load() }, [active, session])
  useEffect(() => {
    refresh()
    if (!active) return
    const visible = () => { if (document.visibilityState === 'visible') refresh() }
    const restored = (event: PageTransitionEvent) => { if (event.persisted) refresh() }
    window.addEventListener('focus', refresh)
    window.addEventListener('pageshow', restored)
    document.addEventListener('visibilitychange', visible)
    return () => {
      window.removeEventListener('focus', refresh)
      window.removeEventListener('pageshow', restored)
      document.removeEventListener('visibilitychange', visible)
    }
  }, [active, refresh])
  useEffect(() => {
    const owned = sessions.current
    const beforeUnload = (event: BeforeUnloadEvent) => {
      if ([...owned.values()].some(value => value.getSnapshot().dirty || value.getSnapshot().saving)) {
        event.preventDefault()
        event.returnValue = ''
      }
    }
    window.addEventListener('beforeunload', beforeUnload)
    return () => {
      window.removeEventListener('beforeunload', beforeUnload)
      for (const value of owned.values()) value.dispose()
    }
  }, [])
  const unsaved = [...sessions.current.values()].filter(value => value.getSnapshot().dirty)
  const flushAll = async () => {
    for (const value of sessions.current.values()) await value.flush()
  }
  return { session, snapshot, refresh, unsaved, flushAll }
}
