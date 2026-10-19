import { useCallback, useEffect, useState } from 'react'

export type ReadState<T> = { status: 'loading' } | { status: 'ready'; data: T } | { status: 'error'; error: unknown }

export function useAuditRead<T>(read: () => Promise<T>, scope = '') {
  const [response, setResponse] = useState<{
    read: typeof read; scope: string; version: number; state: ReadState<T>
  } | null>(null)
  const [version, setVersion] = useState(0)
  const refresh = useCallback(() => {
    setVersion((value) => value + 1)
  }, [])

  useEffect(() => {
    let active = true
    void Promise.resolve().then(read).then(
      (data) => { if (active) setResponse({ read, scope, version, state: { status: 'ready', data } }) },
      (error: unknown) => { if (active) setResponse({ read, scope, version, state: { status: 'error', error } }) },
    )
    return () => { active = false }
  }, [read, scope, version])

  useEffect(() => {
    window.addEventListener('focus', refresh)
    return () => window.removeEventListener('focus', refresh)
  }, [refresh])
  // Invalidate during render, before effects run, so a new route cannot display the previous record.
  const state: ReadState<T> = response?.read === read && response.scope === scope && response.version === version
    ? response.state : { status: 'loading' }
  return { state, refresh }
}
