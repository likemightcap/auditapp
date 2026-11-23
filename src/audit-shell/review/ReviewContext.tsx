import { createContext, useContext } from 'react'
import type { SectionId } from '../routes'
import type { CompletionState, RequirementState } from '../progress'
import { sectionFor, subsectionFor, type Evaluation } from './presentation'

export const ReviewContext = createContext<{ result: Evaluation | null; section?: SectionId }>({ result: null })

export function useFieldRequirement(path: string): RequirementState | undefined {
  const units = useContext(ReviewContext).result?.units.filter(unit => unit.path === path && unit.kind === 'observation')
  return units?.length ? units.every(unit => unit.satisfied) ? 'required_satisfied' : 'required_unanswered' : undefined
}

export function useRecordRequirements() {
  const { result } = useContext(ReviewContext)
  return (path: string): RequirementState | undefined => {
    const units = result?.units.filter(unit => unit.path === path || unit.path.startsWith(`${path}/`))
    return units?.length ? units.every(unit => unit.satisfied) ? 'required_satisfied' : 'required_unanswered' : undefined
  }
}

export function useSubsectionCompletion() {
  const { result, section } = useContext(ReviewContext)
  return (id: string): CompletionState | undefined => {
    if (!result) return undefined
    const matches = (module: Parameters<typeof sectionFor>[0], path: string) =>
      sectionFor(module) === section && subsectionFor(module, path) === id
    if (result.blocking.some(issue => matches(issue.module, issue.path))) return 'attention'
    const units = result.units.filter(unit => matches(unit.module, unit.path))
    return units.length ? units.every(unit => unit.satisfied) ? 'complete' : 'incomplete' : 'not_applicable'
  }
}
