import type { AuditJob } from '../../domain/audit/model'
import { Icon } from '../Icon'
import { fieldText, jobAddress, jobCustomer, jobStatus } from './jobDetails'
import type { ReadState } from './useAuditRead'
import { AuditProgress, PhotoActions } from '../DesignSystem'
import type { ProgressPresentation } from '../progress'

export function JobContext({ preview, state, saveLabel = 'Local record loaded', saveState = 'loaded',
  progress = { state: 'not_configured', percentage: null } }: {
  preview: boolean; state: ReadState<AuditJob | null>; saveLabel?: string; saveState?: string
  progress?: ProgressPresentation
}) {
  const job = !preview && state.status === 'ready' ? state.data : null
  const message = preview ? 'Workspace preview'
    : state.status === 'loading' ? 'Opening local job...'
      : state.status === 'error' ? 'Job unavailable' : 'Job not found in this browser'

  return <section className={`audit-job-context${job ? ' audit-record-summary' : ''}`}
    data-job-id={job?.id} aria-label="Active job">
    <div className="audit-property-toolbar">
      <a className="audit-button audit-button-secondary" href="#/" aria-label="Change job">
        <Icon name="previous" /><span>My Jobs</span>
      </a>
      <span className="audit-local-status" data-save-state={saveState} role="status">
        <Icon name={job && saveState === 'saved' ? 'check' : saveState === 'error' ? 'attention' : 'storage'} />{job ? saveLabel : message}
      </span>
      <PhotoActions scope="Job" />
    </div>
    <div className="audit-property-overview">
      <div className="audit-property-image" role="img" aria-label="No property photo">
        <Icon name="home" /><span>No property photo</span>
      </div>
      <div className="audit-job-context-text" role="region" aria-label="Job identity" tabIndex={0}
        title={job ? jobAddress(job) : undefined}>
        <strong>{job ? fieldText(job.property.addressLine1) : message}</strong>
        {job ? <>
          <p className="audit-property-location"><Icon name="location" />
            {[job.property.addressLine2, job.property.city, job.property.state, job.property.postalCode]
              .flatMap(field => field.state === 'answered' && field.value ? [field.value] : []).join(', ') || 'Location not entered'}</p>
          <p className="audit-property-meta"><span className="audit-job-status">{jobStatus(job)}</span>
            <span><Icon name="recent" />Audit date: {fieldText(job.auditMetadata.auditDate)}</span>
            {job.auditMetadata.auditor.state === 'answered' && <span><Icon name="users" />{fieldText(job.auditMetadata.auditor)}</span>}
          </p>
          <span className="audit-sr-only">Customer: {jobCustomer(job)}</span>
        </> : <p>{preview ? 'Navigation preview only. No job record is selected.' : 'No job record is currently loaded.'}</p>}
      </div>
      {job && <AuditProgress progress={progress} ring />}
    </div>
  </section>
}
