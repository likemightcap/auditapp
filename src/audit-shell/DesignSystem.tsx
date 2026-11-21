import type { CSSProperties, ReactNode } from 'react'
import { Icon } from './Icon'
import type { IconName } from './Icon'
import type { CompletionState, ProgressPresentation, RequirementState } from './progress'

const completionLabels: Record<CompletionState, string> = {
  not_configured: 'Progress not configured', incomplete: 'Incomplete', complete: 'Complete',
  attention: 'Attention required', not_applicable: 'Not applicable',
}
const requirementLabels: Record<RequirementState, string> = {
  not_configured: 'Requirements not configured', optional: 'Optional', required_unanswered: 'Required, unanswered',
  required_satisfied: 'Required, satisfied', not_applicable: 'Not applicable',
}
export function StatusMarker({ state, compact = false }: { state: CompletionState; compact?: boolean }) {
  return <span className="audit-status-marker" data-state={state} title={completionLabels[state]}>
    <span className="audit-status-dot" aria-hidden="true">{state === 'complete' ? <Icon name="check" /> :
      state === 'attention' ? '!' : null}</span>
    <span className={compact ? 'audit-sr-only' : undefined}>{completionLabels[state]}</span>
  </span>
}
export function RequirementMarker({ state }: { state: RequirementState }) {
  return <span className="audit-requirement-marker" data-requirement={state} title={requirementLabels[state]}>
    <span aria-hidden="true">{state === 'required_satisfied' ? <Icon name="check" /> :
      state === 'required_unanswered' ? '*' : '-'}</span>
    <span className="audit-sr-only">{requirementLabels[state]}</span>
  </span>
}
export function AuditProgress({ progress, ring = false }: { progress: ProgressPresentation; ring?: boolean }) {
  const percentage = progress.percentage
  if (percentage !== null && (!Number.isFinite(percentage) || percentage < 0 || percentage > 100)) {
    throw new Error('Audit progress must be between 0 and 100.')
  }
  const label = progress.state === 'not_configured' ? completionLabels.not_configured :
    percentage === null ? 'Progress needs applicability review' : `${percentage}% complete`
  return <div className={`audit-progress${ring ? ' audit-progress-ring' : ''}`} aria-label={label}>
    <div className="audit-progress-visual" role={percentage === null ? undefined : 'progressbar'}
      aria-label={percentage === null ? undefined : 'Audit completion'} aria-valuenow={percentage ?? undefined}
      aria-valuemin={percentage === null ? undefined : 0} aria-valuemax={percentage === null ? undefined : 100}
      style={{ '--audit-progress': `${percentage ?? 0}%` } as CSSProperties}>
      {ring && <span><strong>{percentage === null ? <Icon name="review" /> : `${percentage}%`}</strong>
        <small>{percentage === null ? 'Not configured' : 'Complete'}</small></span>}
    </div>
    <span className="audit-progress-label">{label}</span>
  </div>
}
export function PhotoActions({ scope }: { scope: string }) {
  return <>
    <button className="audit-button audit-photo-action" type="button" disabled
      aria-label={`Take Photos: ${scope} camera capture not available yet`} title={`${scope} camera capture is not available yet`}>
      <Icon name="camera" /><span>Take Photos <small>Coming later</small></span>
    </button>
    <button className="audit-button audit-button-secondary audit-photo-action" type="button" disabled
      aria-label={`Add Photos: ${scope} photo selection not available yet`} title={`${scope} photo selection is not available yet`}>
      <Icon name="gallery" /><span>Add Photos <small>Coming later</small></span>
    </button>
  </>
}
export function ModalHeading({ id, icon, title, subtitle }: { id: string; icon: IconName; title: string; subtitle: string }) {
  return <div className="audit-modal-heading"><span className="audit-section-emblem"><Icon name={icon} /></span>
    <div><h2 id={id}>{title}</h2><p>{subtitle}</p></div></div>
}
export function PanelHeading({ icon, title, children }: { icon: IconName; title: string; children?: ReactNode }) {
  return <div className="audit-panel-heading"><h2><Icon name={icon} />{title}</h2>
    {children ?? <StatusMarker state="not_configured" compact />}</div>
}
