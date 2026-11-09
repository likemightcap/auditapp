import { useEffect, useLayoutEffect, useRef } from 'react'
import type { Project } from '../types'
import type { LayoutSession } from './LayoutSession'

// Read the existing editor's live boundaries; do not change its interaction state.
export function useLayoutActivity(session: LayoutSession | undefined, key: string, busy: () => boolean, project: Project) {
  const read = useRef(busy)
  read.current = busy
  useLayoutEffect(() => session?.registerActivity(key, () => read.current()), [session, key])
  useEffect(() => { session?.observe(project) })
}
