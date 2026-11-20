import { Icon } from './Icon'
import { AuditProgress, StatusMarker } from './DesignSystem'
import { auditSections, workspaceHref, type SectionId } from './routes'
import type { WorkflowProgress } from './progress'
import type { CSSProperties } from 'react'

export function WorkflowNavigation({ jobId, section, progress }: {
  jobId: string; section: SectionId; progress: WorkflowProgress
}) {
  return <nav className="audit-workflow" aria-label="Audit workflow">
    {auditSections.map((item, index) => <a key={item.id} href={workspaceHref(jobId, item.id)}
      style={{ '--audit-step-order': auditSections.length - index } as CSSProperties}
      className="audit-workflow-step" aria-current={section === item.id ? 'step' : undefined}
      data-state={progress.sections[item.id].state}
      title={item.id === 'testing' || item.id === 'review' ? `${item.title}: planned workspace, not implemented` : item.title}>
      <Icon name={item.id} /><span>{item.id === 'review' ? 'Review' : item.title}</span>
      <StatusMarker state={progress.sections[item.id].state} compact />
      {(item.id === 'testing' || item.id === 'review') && <span className="audit-sr-only">Planned workspace</span>}
    </a>)}
  </nav>
}

export function WorkflowFooter({ jobId, section, progress }: {
  jobId: string; section: SectionId; progress: WorkflowProgress
}) {
  const index = auditSections.findIndex(item => item.id === section)
  const current = auditSections[index]
  const previous = auditSections[index - 1]
  const next = auditSections[index + 1]
  return <footer className="audit-workflow-footer">
    <div className="audit-workflow-current"><span className="audit-icon-tile"><Icon name={section} /></span>
      <span><strong>{current.title}</strong><small>Step {index + 1} of {auditSections.length}</small></span></div>
    <AuditProgress progress={progress.overall} />
    <nav aria-label="Workflow previous and next">
      {previous ? <a className="audit-button audit-button-secondary" href={workspaceHref(jobId, previous.id)}
        aria-label={`Previous: ${previous.title}`}><Icon name="previous" /><span>Previous</span></a> :
        <button className="audit-button audit-button-secondary" type="button" disabled><Icon name="previous" /><span>Previous</span></button>}
      {next ? <a className="audit-button" href={workspaceHref(jobId, next.id)}>
        <span>Next: {next.id === 'review' ? 'Review' : next.title}</span><Icon name="next" /></a> :
        <button className="audit-button" type="button" disabled>End of workflow</button>}
    </nav>
  </footer>
}
