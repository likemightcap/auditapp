import { useEffect, useState, useSyncExternalStore } from 'react'

export const sidebarPreferenceKey = 'audit-app.audit-ui.sidebar.v1'

export function readSidebarPreference(storage: Pick<Storage, 'getItem'>): boolean | null {
  const value = storage.getItem(sidebarPreferenceKey)
  if (value === null) return null
  if (value === 'collapsed') return true
  if (value === 'expanded') return false
  throw new Error('Unrecognized audit sidebar preference.')
}

export function writeSidebarPreference(storage: Pick<Storage, 'setItem'>, collapsed: boolean) {
  storage.setItem(sidebarPreferenceKey, collapsed ? 'collapsed' : 'expanded')
}

function subscribeToPortrait(onChange: () => void) {
  const query = window.matchMedia('(max-width: 900px)')
  query.addEventListener('change', onChange)
  return () => query.removeEventListener('change', onChange)
}
const isPortraitWidth = () => window.matchMedia('(max-width: 900px)').matches
const preferenceError = 'Sidebar preference could not be remembered. Navigation still works for this session.'

function loadPreference() {
  try {
    return { value: readSidebarPreference(window.localStorage), error: null }
  } catch (error) {
    console.warn('Unable to read audit sidebar preference.', error)
    return { value: null, error: preferenceError }
  }
}

export function useSidebarPreference() {
  const [preference, setPreference] = useState<{ value: boolean | null; error: string | null }>(loadPreference)
  const portrait = useSyncExternalStore(subscribeToPortrait, isPortraitWidth)
  const collapsed = preference.value ?? portrait

  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key === sidebarPreferenceKey || event.key === null) setPreference(loadPreference())
    }
    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
  }, [])

  const toggle = () => {
    const next = !collapsed
    try {
      writeSidebarPreference(window.localStorage, next)
      setPreference({ value: next, error: null })
    } catch (error) {
      console.warn('Unable to save audit sidebar preference.', error)
      setPreference({ value: next, error: preferenceError })
    }
  }
  return { collapsed, toggle, error: preference.error, dismissError: () => setPreference((value) => ({ ...value, error: null })) }
}
