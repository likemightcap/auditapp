import { useCallback, useEffect, useMemo, useReducer, useRef, useSyncExternalStore } from 'react'
import type { AuditRepository } from '../../repositories/AuditRepository'
import { JobSession, type JobSnapshot } from './JobSession'
import type { FieldOwnershipResolver } from '../../domain/audit/fieldOwnership'

const empty: JobSnapshot = {
  base: null, read: { status: 'ready', data: null }, cells: {}, dirty: [], errors: {},
  saving: false, error: null, review: null, reviewing: false, saved: false, section: 'customer', buildingSection: 'general', ownership: null, customFields: [],
}
const subscribeEmpty = () => () => {}
const getEmpty = () => empty

export function useJobSession(repository: AuditRepository, id: string | null, route: string, onSaved: () => void, resolveOwnership?: FieldOwnershipResolver) {
  const sessions = useRef(new Map<string, JobSession>())
  const ownershipResolver = useRef(resolveOwnership)
  ownershipResolver.current = resolveOwnership
  const [, changed] = useReducer((value: number) => value + 1, 0)
  const session = useMemo(() => {
    if (id === null) return null
    let value = sessions.current.get(id)
    if (!value) {
      value = new JobSession(id, repository, onSaved, changed, (job) => ownershipResolver.current ? ownershipResolver.current(job) : null)
      sessions.current.set(id, value)
    }
    return value
  }, [id, repository, onSaved])
  const snapshot = useSyncExternalStore(session?.subscribe ?? subscribeEmpty, session?.getSnapshot ?? getEmpty)
  const refresh = useCallback(() => { if (session) void session.load() }, [session])
  useEffect(() => {
    refresh()
    window.addEventListener('focus', refresh)
    return () => { window.removeEventListener('focus', refresh); session?.leave() }
  }, [session, route, refresh, resolveOwnership])
  useEffect(() => {
    const current = sessions.current
    for (const value of current.values()) value.resume()
    const beforeUnload = (event: BeforeUnloadEvent) => {
      if ([...current.values()].some((value) => value.getSnapshot().dirty.length || value.getSnapshot().saving)) {
        event.preventDefault()
        event.returnValue = ''
      }
    }
    window.addEventListener('beforeunload', beforeUnload)
    return () => {
      window.removeEventListener('beforeunload', beforeUnload)
      for (const value of current.values()) value.pause()
    }
  }, [])
  const unsaved = [...sessions.current.values()].filter((value) => value.getSnapshot().dirty.length > 0)
  const flushAll = async () => {
    for (const value of sessions.current.values()) {
      if (value.getSnapshot().dirty.length || value.getSnapshot().saving) await value.flush()
    }
  }
  return { session, snapshot, refresh, unsaved, flushAll }
}
