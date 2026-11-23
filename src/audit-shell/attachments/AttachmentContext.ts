import { createContext } from 'react'
import type { ReactNode } from 'react'
import type { NoteGroup } from './noteBindings'

export const AttachmentContext = createContext<{
  groups: (items: readonly NoteGroup[], selected: string) => void
  floors: (items: readonly NoteGroup[]) => void
  renderPanel: (id: 'notes' | 'photos') => ReactNode
  selected: 'notes' | 'photos' | null
  select: (id: 'notes' | 'photos' | null) => void
  photos?: boolean
} | null>(null)
