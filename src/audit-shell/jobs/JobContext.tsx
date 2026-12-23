import type { AuditJob } from '../../domain/audit/model'
import { Icon } from '../Icon'
import { fieldText, jobAddress, jobCustomer, jobStatus } from './jobDetails'
import type { ReadState } from './useAuditRead'
import { AuditProgress } from '../DesignSystem'
import type { ProgressPresentation } from '../progress'
import type { PropertyPhotoRepository } from '../../repositories/AuditPhotos'
import { PropertyPhoto } from './PropertyPhoto'

export function JobContext({ preview, state, saveFeedback, photos, onStorage,
  progress = { state: 'not_configured', percentage: null } }: {
  preview: boolean; state: ReadState<AuditJob | null>
  saveFeedback?: { state: 'saving' | 'error' | 'dirty' | 'saved'; label: string }
  progress?: ProgressPresentation; photos?: PropertyPhotoRepository; onStorage?: () => void
}) {
  const job = !preview && state.status === 'ready' ? state.data : null
  const message = preview ? 'Workspace preview'
    : state.status === 'loading' ? 'Opening local job...'
      : state.status === 'error' ? 'Job unavailable' : 'Job not found in this browser'
  const closeMenu = (element: Element) => element.closest('details')?.removeAttribute('open')

  return <section className={`audit-job-context${job ? ' audit-record-summary' : ''}`}
    data-job-id={job?.id} aria-label="Active job">
    <div className="audit-property-overview">
      {job ? <PropertyPhoto jobId={job.id} repository={photos} /> : <div className="audit-property-image" role="img" aria-label="No property photo">
        <Icon name="home" /><span>No photo</span>
      </div>}
      <div className="audit-job-context-text" role="region" aria-label="Job identity" tabIndex={0}
        title={job ? jobAddress(job) : undefined}>
        <div className="audit-job-title"><strong>{job ? fieldText(job.property.addressLine1) : message}</strong>
          {job && <span className="audit-job-status" data-status={job.status === 'complete' || job.status === 'submitted' ? 'done' : undefined}>{jobStatus(job)}</span>}</div>
        {job ? <>
          <p className="audit-property-meta">
            <span className="audit-property-location"><Icon name="location" />
              {[job.property.addressLine2, job.property.city, job.property.state, job.property.postalCode]
                .flatMap(field => field.state === 'answered' && field.value ? [field.value] : []).join(', ') || 'Location not entered'}</span>
            <span><Icon name="calendar" />Audit date: {fieldText(job.auditMetadata.auditDate)}</span>
            {job.auditMetadata.auditor.state === 'answered' && <span><Icon name="users" />{fieldText(job.auditMetadata.auditor)}</span>}
          </p>
          <span className="audit-sr-only">Customer: {jobCustomer(job)}</span>
        </> : <p>{preview ? 'Navigation preview only. No job record is selected.' : 'No job record is currently loaded.'}</p>}
      </div>
      {job && saveFeedback && <span className="audit-local-status" data-save-state={saveFeedback.state} role="status">
        {saveFeedback.label}{saveFeedback.state === 'saved' ? <Icon name="check" /> : saveFeedback.state === 'error' ? <Icon name="warning" /> : null}
      </span>}
      {job && <AuditProgress progress={progress} ring />}
      {job && <details className="audit-job-menu" onKeyDown={event => {
        if (event.key !== 'Escape' || !event.currentTarget.open) return
        event.currentTarget.open = false
        event.currentTarget.querySelector('summary')?.focus()
      }} onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) event.currentTarget.open = false }}>
        <summary aria-label="More job options"><Icon name="more" /></summary>
        <div>
          <a href="#/" onClick={event => closeMenu(event.currentTarget)}><Icon name="home" />My Jobs</a>
          <a href="#/new" onClick={event => closeMenu(event.currentTarget)}><Icon name="plus" />New Job</a>
          <button type="button" onClick={event => { closeMenu(event.currentTarget); onStorage?.() }}><Icon name="storage" />Storage information</button>
        </div>
      </details>}
    </div>
  </section>
}
