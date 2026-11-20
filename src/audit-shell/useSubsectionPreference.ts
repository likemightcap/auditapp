import { useState } from 'react'
import { readWorkspacePreference, rememberWorkspace, type SubsectionModule } from './workspacePreference'

export function useSubsectionPreference<Id extends string>(jobId: string, module: SubsectionModule,
  items: readonly { id: Id }[], initial: Id) {
  const [state, setState] = useState(() => {
    try {
      const saved = readWorkspacePreference(window.localStorage, jobId)?.subsections[module]
      return { selected: items.find(item => item.id === saved)?.id ?? initial, error: null as string | null }
    } catch (error) {
      console.warn('Unable to restore audit subsection.', error)
      return { selected: initial, error: 'Saved subsection could not be restored. Your audit data is unchanged.' }
    }
  })
  const select = (selected: Id) => {
    try {
      rememberWorkspace(window.localStorage, jobId, module, { [module]: selected })
      setState({ selected, error: null })
    } catch (error) {
      console.warn('Unable to remember audit subsection.', error)
      setState({ selected, error: 'Subsection could not be remembered. Navigation still works in this tab.' })
    }
  }
  return { ...state, select }
}
