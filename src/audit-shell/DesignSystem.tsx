import type { CSSProperties, ReactNode } from 'react'
import { Icon } from './Icon'
import type { IconName } from './Icon'
import type { CompletionState, ProgressPresentation, RequirementState } from './progress'
import { useRecordRequirements, useSubsectionCompletion } from './review/ReviewContext'

const completionLabels: Record<CompletionState, string> = {
  not_configured: 'Progress not configured', incomplete: 'Incomplete', complete: 'Complete',
  attention: 'Attention required', not_applicable: 'Not applicable', optional: 'No required entries',
}
const requirementLabels: Record<RequirementState, string> = {
  not_configured: 'Requirements not configured', optional: 'Optional', required_unanswered: 'Required, unanswered',
  required_satisfied: 'Required, satisfied', not_applicable: 'Not applicable',
}
// One symmetric check used by every completion indicator so it sits optically centred at any size.
export function CheckGlyph() {
  return <svg className="audit-check-glyph" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
    <path d="M4 8.4 6.9 11.2 12 5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
}
export function StatusMarker({ state, compact = false }: { state: CompletionState; compact?: boolean }) {
  return <span className="audit-status-marker" data-state={state} title={completionLabels[state]}>
    <span className="audit-status-dot" aria-hidden="true">{state === 'complete' ? <CheckGlyph /> :
      state === 'attention' ? <svg className="audit-check-glyph" viewBox="0 0 16 16" focusable="false"><path d="M8 4.2v4.6M8 11.6v.1" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" /></svg> : null}</span>
    <span className={compact ? 'audit-sr-only' : undefined}>{completionLabels[state]}</span>
  </span>
}
export function RequirementMarker({ state }: { state: RequirementState }) {
  return <span className="audit-requirement-marker" data-requirement={state} title={requirementLabels[state]}>
    <span className="audit-requirement-glyph" aria-hidden="true">{state === 'required_satisfied' ? <CheckGlyph /> : null}</span>
    <span className="audit-sr-only">{requirementLabels[state]}</span>
  </span>
}
export function RecordRequirement({ path }: { path: string }) {
  const state = useRecordRequirements()(path)
  return state ? <RequirementMarker state={state} /> : null
}
export function AuditProgress({ progress, ring = false }: { progress: ProgressPresentation; ring?: boolean }) {
  const percentage = progress.percentage
  if (percentage !== null && (!Number.isFinite(percentage) || percentage < 0 || percentage > 100)) {
    throw new Error('Audit progress must be between 0 and 100.')
  }
  const label = progress.state === 'not_configured' ? completionLabels.not_configured :
    percentage === null ? 'Progress needs applicability review' : `${percentage}% complete`
  return <div className={`audit-progress${ring ? ' audit-progress-ring' : ''}`} aria-label={label} data-complete={percentage === 100 ? 'true' : undefined}>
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
export function PhotoActions({ scope, onTake, onAdd }: { scope: string; onTake?: () => void; onAdd?: () => void }) {
  return <>
    <button className="audit-button audit-photo-action" type="button" disabled={!onTake} onClick={onTake}
      title={onTake ? `${scope}: use the camera where supported, or select a file` : 'Open a saved audit section to take photos'}>
      <Icon name="camera" /><span>Take photo</span>
    </button>
    <button className="audit-button audit-button-secondary audit-photo-action" type="button" disabled={!onAdd} onClick={onAdd}
      title={onAdd ? `${scope}: select images from this device` : 'Open a saved audit section to add photos'}>
      <Icon name="gallery" /><span>Add photos</span>
    </button>
  </>
}
export function ModalHeading({ id, icon, title, subtitle }: { id: string; icon: IconName; title: string; subtitle: string }) {
  return <div className="audit-modal-heading"><span className="audit-section-emblem"><Icon name={icon} /></span>
    <div><h2 id={id}>{title}</h2><p>{subtitle}</p></div></div>
}
export function PanelHeading({ icon, title, children, subsection }: { icon: IconName; title: string; children?: ReactNode; subsection?: string }) {
  const completion = useSubsectionCompletion()
  return <div className="audit-panel-heading"><h2><Icon name={icon} />{title}</h2>
    {children}{(!children || subsection) && <StatusMarker state={subsection ? completion(subsection) ?? 'not_configured' : 'not_configured'} compact />}</div>
}
