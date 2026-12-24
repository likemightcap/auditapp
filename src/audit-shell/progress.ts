import type { CompletionResult, evaluateCompletion } from '../domain/validation/completion'
import type { SectionId } from './routes'

export type CompletionState = 'not_configured' | 'incomplete' | 'complete' | 'attention' | 'not_applicable' | 'optional'
export type RequirementState = 'not_configured' | 'optional' | 'required_unanswered' | 'required_satisfied' | 'not_applicable'
export interface ProgressPresentation {
  state: CompletionState
  percentage: number | null
}
export interface WorkflowProgress {
  profile: { id: string; version: number } | null
  overall: ProgressPresentation
  sections: Record<SectionId, ProgressPresentation>
}

const neutral = (): ProgressPresentation => ({ state: 'not_configured', percentage: null })
function present(result: CompletionResult): ProgressPresentation {
  if (result.status === 'complete' && !result.applicableRequired && !result.undeterminedRequired) {
    return { state: 'not_applicable', percentage: null }
  }
  return { state: result.status === 'complete' ? 'complete' :
    result.status === 'needs_attention' ? 'attention' : 'incomplete', percentage: result.percentage }
}
function combine(results: CompletionResult[]): ProgressPresentation {
  const required = results.reduce((sum, item) => sum + item.applicableRequired, 0)
  const satisfied = results.reduce((sum, item) => sum + item.satisfied, 0)
  if (!required && results.every(item => item.status === 'complete' && !item.undeterminedRequired)) {
    return { state: 'not_applicable', percentage: null }
  }
  return {
    state: results.some(item => item.status === 'needs_attention') ? 'attention' :
      results.every(item => item.status === 'complete') ? 'complete' : 'incomplete',
    percentage: results.some(item => item.percentage === null) ? null :
      required ? Math.floor(satisfied / required * 100) : 100,
  }
}

// This adapter consumes the existing policy engine; it never infers requirements from populated fields.
export function presentWorkflowProgress(result: ReturnType<typeof evaluateCompletion> | null): WorkflowProgress {
  const sections = { job: neutral(), building: neutral(), envelope: neutral(), 'hvac-dhw': neutral(),
    testing: neutral(), layout: neutral(), review: neutral() }
  if (!result) return { profile: null, overall: neutral(), sections }
  for (const key of ['building', 'envelope', 'testing', 'layout'] as const) {
    sections[key] = present(result.modules[key])
  }
  sections.job = combine([result.modules.job, result.modules.utilities])
  sections['hvac-dhw'] = combine([result.modules.hvac, result.modules.dhw])
  return { profile: { id: result.profileId, version: result.profileVersion }, overall: result.canComplete && !result.overall.applicableRequired
    ? { state: 'complete', percentage: 100 } : present(result.overall), sections }
}
