import type { AuditJob } from '../../domain/audit/model'
import { Icon } from '../Icon'
import { fieldText, jobAddress, jobCustomer, jobStatus } from './jobDetails'
import type { ReadState } from './useAuditRead'

export function JobContext({ preview, state, onLayout, openingLayout = false }: {
  preview: boolean; state: ReadState<AuditJob | null>; onLayout?: () => void; openingLayout?: boolean
}) {
  const job = !preview && state.status === 'ready' ? state.data : null
  const message = preview ? 'Workspace preview'
    : state.status === 'loading' ? 'Opening local job...'
      : state.status === 'error' ? 'Job unavailable' : 'Job not found in this browser'

  return <section className={`audit-job-context${job ? ' audit-record-summary' : ''}`}
    data-job-id={job?.id} aria-label="Active job">
    <div className="audit-job-context-text" role="region" aria-label="Job identity" tabIndex={0}>
      <strong>{job ? jobAddress(job) : message}</strong>
      {job ? <p><span>{jobCustomer(job)}</span><span className="audit-job-status">{jobStatus(job)}</span>
        <span>Audit date: {fieldText(job.auditMetadata.auditDate)}</span></p>
        : <p>{preview ? 'Navigation preview only. No job record is selected.' : 'No job record is currently loaded.'}</p>}
    </div>
    {job && onLayout && <button className="audit-button audit-button-secondary" type="button" onClick={onLayout} disabled={openingLayout}
      aria-label="Open job layout"><Icon name="layout" /><span>Layout</span></button>}
    <a className="audit-button audit-button-secondary" href="#/" aria-label="Change job">
      <Icon name="recent" /><span className="audit-change-job-label">Change job</span>
    </a>
  </section>
}
