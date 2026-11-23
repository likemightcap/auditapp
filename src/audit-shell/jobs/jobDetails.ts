import { createAuditJob, parseAuditJob } from '../../domain/audit/model.ts'
import type { AuditJob } from '../../domain/audit/model.ts'
import { answered } from '../../domain/audit/fields.ts'
import type { Field, Provenance } from '../../domain/audit/fields.ts'
import { AuditDataError, date, identifier } from '../../domain/audit/schema.ts'
import { jobStatuses } from '../../domain/options/catalogs.ts'
import { AuditRepositoryError } from '../../repositories/AuditRepository.ts'
import type { RepositoryErrorCode } from '../../repositories/AuditRepository.ts'

export interface NewJobValues {
  customerName: string
  addressLine1: string
  addressLine2: string
  city: string
  state: string
  postalCode: string
  auditDate: string
}

export const emptyNewJob: NewJobValues = {
  customerName: '', addressLine1: '', addressLine2: '', city: '', state: '', postalCode: '', auditDate: '',
}
export type NewJobErrors = Partial<Record<keyof NewJobValues, string>>

export function validateNewJob(values: NewJobValues): NewJobErrors {
  const errors: NewJobErrors = {}
  if (!values.customerName.trim()) errors.customerName = 'Enter the customer name.'
  if (!values.addressLine1.trim()) errors.addressLine1 = 'Enter the street address.'
  if (values.auditDate.trim()) {
    try { date.parse(values.auditDate.trim()) }
    catch (error) {
      if (!(error instanceof AuditDataError)) throw error
      errors.auditDate = 'Enter a valid calendar date.'
    }
  }
  return errors
}

export function buildNewJob(values: NewJobValues, previousAttempt?: AuditJob): AuditJob {
  const errors = validateNewJob(values)
  if (Object.keys(errors).length) throw new AuditDataError('newJob', Object.values(errors).join(' '))
  if (previousAttempt && previousAttempt.revision !== 0) {
    throw new AuditDataError('newJob', 'Only an unsaved creation attempt may be retried.')
  }
  const job = previousAttempt ? parseAuditJob(previousAttempt) : createAuditJob()
  const provenance: Provenance = { source: 'manual', recordedAt: new Date().toISOString(), reference: null }
  const text = (value: string): Field<string> => value.trim()
    ? answered(value.trim(), provenance) : { state: 'unanswered' }
  job.customer.owners = [{ id: job.customer.owners[0]?.id ?? identifier.create(), name: text(values.customerName) }]
  for (const key of ['addressLine1', 'addressLine2', 'city', 'state', 'postalCode'] as const) {
    job.property[key] = text(values[key])
  }
  job.auditMetadata.auditDate = text(values.auditDate)
  return parseAuditJob(job)
}

export function fieldText(field: Field<string>): string {
  switch (field.state) {
    case 'answered': return field.value || 'Empty value'
    case 'unanswered': return 'Not entered'
    case 'unknown': return 'Unknown'
    case 'not_observed': return 'Not observed'
    case 'not_applicable': return 'Not applicable'
  }
}

export function jobAddress(job: AuditJob): string {
  const address = [fieldText(job.property.addressLine1)]
  for (const field of [job.property.addressLine2, job.property.city, job.property.state, job.property.postalCode]) {
    if (field.state === 'answered' && field.value) address.push(field.value)
  }
  return address.join(', ')
}

export const jobCustomer = (job: AuditJob) => job.customer.owners.length
  ? job.customer.owners.map((owner) => fieldText(owner.name)).join(' / ') : 'Not entered'

export const jobStatus = (job: AuditJob) => job.status === 'complete' && job.review.profileId !== null ? 'Locally completed' :
  jobStatuses.find(({ code }) => code === job.status)!.label
export const submissionStatus = (job: AuditJob) => job.status === 'submitted' ? 'Marked submitted' : 'Not submitted'

const storageMessages: Record<RepositoryErrorCode, string> = {
  unavailable: 'IndexedDB is unavailable. Enable browser storage before saving a job.',
  blocked: 'Another audit tab is blocking storage. Close that tab, then retry.',
  closed: 'This storage connection is closed. Keep any unsaved details before reloading.',
  quota_exceeded: 'Browser storage is full. Free space without clearing your audit data, then retry.',
  conflict: 'A record with this ID already exists. Open Recent Jobs to check it; nothing was overwritten.',
  not_found: 'This job no longer exists in this browser.',
  invalid_data: 'Audit data could not be read or saved safely. Do not clear browser storage; preserve it for recovery.',
  unsupported_schema: 'This audit data requires a different application version. Do not clear or overwrite it.',
  storage_failure: 'Audit storage failed. Check browser storage access, then retry.',
}

export function storageMessage(error: unknown): string {
  return error instanceof AuditRepositoryError
    ? storageMessages[error.code]
    : 'An unexpected error prevented the storage operation. No success is confirmed; retain your details and retry.'
}
