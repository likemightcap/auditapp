import type { ReactNode } from 'react'
import type { AuditJob } from '../../domain/audit/model'
import type { ReadState } from './useAuditRead'
import { StorageNotice } from './StorageNotice'

export function JobRecord({ state, onRetry, children }: {
  state: ReadState<AuditJob | null>; onRetry: () => void; children: (job: AuditJob) => ReactNode
}) {
  if (state.status === 'loading') return <p className="audit-loading" role="status">Opening local job...</p>
  if (state.status === 'error') return <StorageNotice error={state.error} onRetry={onRetry} />
  if (state.data === null) return <section className="audit-placeholder" role="status">
    <h2>Job not found in this browser</h2>
    <p>It may have been removed or saved on another browser or origin. No new record has been created.</p>
    <a className="audit-button" href="#/">Back to Recent Jobs</a>
  </section>
  return children(state.data)
}
