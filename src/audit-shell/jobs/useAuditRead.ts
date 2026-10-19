import { useCallback, useEffect, useState } from 'react'

type ReadState<T> = { status: 'loading' } | { status: 'ready'; data: T } | { status: 'error'; error: unknown }

export function useAuditRead<T>(read: () => Promise<T>) {
  const [state, setState] = useState<ReadState<T>>({ status: 'loading' })
  const [version, setVersion] = useState(0)
  const refresh = useCallback(() => {
    setState({ status: 'loading' })
    setVersion((value) => value + 1)
  }, [])

  useEffect(() => {
    let active = true
    setState({ status: 'loading' })
    void Promise.resolve().then(read).then(
      (data) => { if (active) setState({ status: 'ready', data }) },
      (error: unknown) => { if (active) setState({ status: 'error', error }) },
    )
    return () => { active = false }
  }, [read, version])

  useEffect(() => {
    window.addEventListener('focus', refresh)
    return () => window.removeEventListener('focus', refresh)
  }, [refresh])
  return { state, refresh }
}
