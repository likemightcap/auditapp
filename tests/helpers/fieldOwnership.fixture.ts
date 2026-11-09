import type { AuditJob } from '../../src/domain/audit/model.ts'
import type { FieldOwnershipContext } from '../../src/domain/audit/fieldOwnership.ts'
import { fieldById, jobFieldKey } from '../../src/audit-shell/job-info/fields.ts'

export function simulatedServiceTitanOwnership(job: AuditJob, building = false): FieldOwnershipContext {
  return {
    version: 1, jobId: job.id, revision: job.revision, mode: 'simulation',
    fields: ['owner-0', '/property/addressLine1', '/property/city', '/auditMetadata/auditDate',
      ...(building ? ['/building/yearBuilt', '/building/conditionedArea', '/household/occupants'] : [])].map((id) => {
      const key = jobFieldKey(job, fieldById(id))
      if (key === null) throw new Error('The synthetic source fixture requires a primary owner.')
      return {
        fieldKey: key, source: 'servicetitan', authoritative: true, editability: 'read_only',
        externalRecord: null, lastSyncedAt: null, lastChangedByUserId: null, syncStatus: 'not_connected',
      }
    }),
  }
}
