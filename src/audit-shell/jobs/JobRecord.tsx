import { useCallback } from 'react'
import type { ReactNode } from 'react'
import type { AuditJob } from '../../domain/audit/model'
import type { AuditRepository } from '../../repositories/AuditRepository'
import { useAuditRead } from './useAuditRead'
import { StorageNotice } from './StorageNotice'

export function JobRecord({ id, repository, children }: {
  id: string; repository: AuditRepository; children: (job: AuditJob) => ReactNode
}) {
  const read = useCallback(() => repository.get(id), [repository, id])
  const { state, refresh } = useAuditRead(read)
  if (state.status === 'loading') return <p className="audit-loading" role="status">Opening local job...</p>
  if (state.status === 'error') return <StorageNotice error={state.error} onRetry={refresh} />
  if (state.data === null) return <section className="audit-placeholder" role="status">
    <h2>Job not found in this browser</h2>
    <p>It may have been removed or saved on another browser or origin. No new record has been created.</p>
    <a className="audit-button" href="#/">Back to Recent Jobs</a>
  </section>
  return children(state.data)
}
