import { Icon } from './Icon'
import type { CSSProperties } from 'react'
import { StatusMarker } from './DesignSystem'
import { auditSections, workspaceHref, type SectionId } from './routes'
import type { WorkflowProgress } from './progress'

export function WorkflowNavigation({ jobId, section, progress }: {
  jobId: string; section: SectionId; progress: WorkflowProgress
}) {
  return <nav className="audit-workflow" aria-label="Audit workflow">
    {auditSections.map(item => <div className="audit-workflow-item" key={item.id}><a href={workspaceHref(jobId, item.id)}
      className="audit-workflow-step" aria-current={section === item.id ? 'step' : undefined}
      data-state={progress.sections[item.id].state}
      title={item.title}>
      <Icon name={item.id} /><span>{item.id === 'review' ? 'Review' : item.title}</span>
      {item.id !== 'review' && <StatusMarker state={progress.sections[item.id].state} compact />}
    </a></div>)}
  </nav>
}

export function WorkflowFooter({ jobId, section, layoutDisabled = false, onOpenLayout }: {
  jobId: string; section: SectionId; layoutDisabled?: boolean; onOpenLayout?: () => void
}) {
  const index = auditSections.findIndex(item => item.id === section)
  const current = auditSections[index]
  const previous = auditSections[index - 1]
  const next = auditSections[index + 1]
  return <footer className="audit-workflow-footer">
    <button className="audit-layout-dock" type="button" aria-label="Open job layout" disabled={layoutDisabled}
      onClick={onOpenLayout}><Icon name="layout" /><span>Layout</span></button>
    <div className="audit-workflow-current"><span className="audit-icon-tile"><Icon name={section} /></span>
      <span><strong>{current.title}</strong><small>Step {index + 1} of {auditSections.length}</small></span></div>
    <div className="audit-step-progress" style={{ '--audit-step': `${(index + 1) / auditSections.length * 100}%` } as CSSProperties} aria-hidden="true">
      <span /><span>{index + 1} of {auditSections.length}</span></div>
    <nav aria-label="Workflow previous and next">
      {previous ? <a className="audit-button audit-button-secondary" href={workspaceHref(jobId, previous.id)}
        aria-label={`Previous: ${previous.title}`}><Icon name="previous" /><span>Previous</span></a> :
        <button className="audit-button audit-button-secondary" type="button" disabled><Icon name="previous" /><span>Previous</span></button>}
      {next ? <a className="audit-button" href={workspaceHref(jobId, next.id)}>
        <span>Next: {next.id === 'review' ? 'Review' : next.title}</span><Icon name="next" /></a> :
        <span id="audit-workflow-finish"><button className="audit-button" type="button" disabled>End of workflow</button></span>}
    </nav>
  </footer>
}
