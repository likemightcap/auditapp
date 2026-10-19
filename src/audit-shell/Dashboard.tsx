import { Icon } from './Icon'
import { auditSections, workspaceHref } from './routes'

export function Dashboard({ jobId }: { jobId: string }) {
  return <section className="audit-dashboard" aria-label="Job dashboard">
    <div className="audit-section-heading"><h2>Audit sections</h2><span>Choose a workspace</span></div>
    <div className="audit-section-grid">
      {auditSections.filter(({ id }) => id !== 'review').map((section) =>
        <a key={section.id} className="audit-section-card" href={workspaceHref(jobId, section.id)}>
          <div className="audit-card-top">
            <span className="audit-icon-tile"><Icon name={section.id} /></span><h3>{section.title}</h3>
          </div>
          <p>{section.description}</p>
          <div className="audit-card-footer">
            <span className="audit-completion-state">Not configured</span>
            <span className="audit-card-action">Open <Icon name="arrow" /></span>
          </div>
        </a>)}
    </div>
    <a className="audit-review-action" href={workspaceHref(jobId, 'review')} aria-label="Review Audit">
      <Icon name="review" /><strong>Review Audit</strong><span>Open review workspace</span><Icon name="arrow" />
    </a>
    <p className="audit-completion-note">Section requirements are not configured yet. No completion percentages are calculated.</p>
  </section>
}
