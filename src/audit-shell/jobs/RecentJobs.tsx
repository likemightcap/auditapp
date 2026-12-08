import { useCallback, useEffect, useState } from 'react'
import type { PropertyPhotoRepository } from '../../repositories/AuditPhotos'
import { JobThumbnail } from './PropertyPhoto'
import type { AuditRepository } from '../../repositories/AuditRepository'
import { Icon } from '../Icon'
import { workspaceHref } from '../routes'
import { fieldText, jobAddress, jobCustomer, jobStatus, submissionStatus } from './jobDetails'
import { useAuditRead } from './useAuditRead'
import { StorageNotice } from './StorageNotice'

const modifiedDate = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' })

export function RecentJobs({ repository }: { repository: AuditRepository }) {
  const read = useCallback(() => repository.list(), [repository])
  const { state, refresh } = useAuditRead(read)
  const [thumbnails, setThumbnails] = useState<ReadonlyMap<string, Blob>>(new Map())
  const jobs = state.status === 'ready' ? state.data : null
  useEffect(() => {
    if (!jobs || !('getPropertyPhotos' in repository)) return
    let current = true
    void (repository as AuditRepository & PropertyPhotoRepository).getPropertyPhotos(jobs.map(job => job.id)).then(
      photos => { if (current) setThumbnails(new Map([...photos].map(([id, photo]) => [id, photo.image]))) }, () => {})
    return () => { current = false }
  }, [jobs, repository])
  return <section className="audit-jobs-page" aria-label="Local audit jobs">
    <div className="audit-jobs-toolbar"><p>Saved in this browser only. No cloud sync.</p>
      <button className="audit-button audit-button-secondary" type="button" onClick={refresh}
        disabled={state.status === 'loading'}>Refresh</button></div>
    <div className="audit-jobs-content audit-scroll-region" tabIndex={0} role="region" aria-label="Job list">
      {state.status === 'loading' && <p className="audit-loading" role="status">Loading local jobs...</p>}
      {state.status === 'error' && <StorageNotice error={state.error} onRetry={refresh} />}
      {state.status === 'ready' && (state.data.length === 0
        ? <div className="audit-empty-state">
          <div className="audit-empty-art"><Icon name="recent" /></div>
          <h2>No local jobs yet</h2><p>Create your first audit job. It will be saved separately from the original map.</p>
          <a className="audit-button" href="#/new"><Icon name="plus" />New Job</a>
        </div>
        : <>
          <p className="audit-list-summary">{state.data.length} {state.data.length === 1 ? 'job' : 'jobs'} · Most recently modified first</p>
          <ul className="audit-job-list">{state.data.map((job) =>
            <li key={job.id}><a className="audit-job-row" href={workspaceHref(job.id)} aria-label={`Open job at ${jobAddress(job)}`}>
              <div className="audit-job-identity"><span className={`audit-section-emblem${thumbnails.has(job.id) ? ' has-photo' : ''}`}>
                  {thumbnails.has(job.id) ? <JobThumbnail image={thumbnails.get(job.id)} /> : <Icon name="home" />}</span>
                <div><h2>{jobAddress(job)}</h2><p>{jobCustomer(job)}</p></div>
                <span className="audit-job-status">{jobStatus(job)}</span></div>
              <dl className="audit-job-facts">
                <div><dt>Audit date</dt><dd>{fieldText(job.auditMetadata.auditDate)}</dd></div>
                <div><dt>Completion</dt><dd title="A completion policy has not been approved.">Not configured</dd></div>
                <div><dt>Submission</dt><dd>{submissionStatus(job)}</dd></div>
                <div><dt>Last modified</dt><dd><time dateTime={job.updatedAt}>{modifiedDate.format(new Date(job.updatedAt))}</time></dd></div>
              </dl>
              <span className="audit-card-action">Open Job <Icon name="arrow" /></span>
            </a></li>)}</ul>
        </>)}
    </div>
  </section>
}
