import * as s from './schema.ts'
import type { AuditJob } from './model.ts'
import type { Field } from './fields.ts'

const source = s.choice([
  'manual', 'measured', 'imported', 'modeling_assumption',
  'servicetitan', 'snuggpro', 'companycam', 'map_geometry', 'calculated',
])
const fieldOwnershipSchema = s.object({
  fieldKey: s.identifier,
  source,
  externalRecord: s.nullable(s.object({
    connectionId: s.identifier, environment: s.identifier, accountId: s.identifier,
    recordType: s.identifier, recordId: s.identifier,
  })),
  lastSyncedAt: s.nullable(s.timestamp),
  authoritative: s.boolean,
  editability: s.choice(['editable', 'read_only']),
  lastChangedByUserId: s.nullable(s.identifier),
  syncStatus: s.choice(['not_connected', 'pending', 'synced', 'stale', 'unavailable', 'disconnected', 'conflict', 'missing']),
})
const contextSchema = s.object({
  version: s.literal(1),
  jobId: s.identifier,
  revision: s.revision,
  mode: s.choice(['verified', 'simulation']),
  fields: s.array(fieldOwnershipSchema),
})
export type FieldOwnership = s.Infer<typeof fieldOwnershipSchema>
export type FieldOwnershipContext = s.Infer<typeof contextSchema>
// A future trusted adapter supplies metadata for the exact record revision; this is not authorization.
export type FieldOwnershipResolver = (job: AuditJob) => unknown

export function parseFieldOwnership(value: unknown, job: AuditJob): FieldOwnershipContext | null {
  if (value === null) return null
  const context = contextSchema.parse(value)
  if (context.jobId !== job.id || context.revision !== job.revision) {
    throw new s.AuditDataError('ownership', 'Field ownership does not match the selected job revision.')
  }
  const keys = new Set<string>()
  for (const field of context.fields) {
    if (keys.has(field.fieldKey)) throw new s.AuditDataError('ownership', 'Duplicate field ownership key.')
    keys.add(field.fieldKey)
    const external = ['servicetitan', 'snuggpro', 'companycam'].includes(field.source)
    if (context.mode === 'verified' && external && field.externalRecord === null) {
      throw new s.AuditDataError('ownership', 'Verified external ownership requires a scoped record reference.')
    }
    if (!external && field.externalRecord !== null) {
      throw new s.AuditDataError('ownership', 'External record reference does not match the field source.')
    }
    if (field.syncStatus === 'synced' && field.lastSyncedAt === null) {
      throw new s.AuditDataError('ownership', 'Synchronized metadata requires a synchronization time.')
    }
  }
  return context
}

const sourceLabels: Record<FieldOwnership['source'], string> = {
  manual: 'Manual entry', measured: 'Measured', imported: 'Imported (provider unverified)',
  modeling_assumption: 'Modeling assumption', servicetitan: 'ServiceTitan', snuggpro: 'Snugg Pro',
  companycam: 'CompanyCam', map_geometry: 'Map-derived', calculated: 'Calculated',
}
const syncLabels: Record<FieldOwnership['syncStatus'], string> = {
  not_connected: 'Not connected', pending: 'Synchronization pending', synced: 'Synchronized',
  stale: 'Data may be stale', unavailable: 'Integration unavailable', disconnected: 'Disconnected',
  conflict: 'Synchronization conflict', missing: 'External value missing',
}
export interface FieldPresentation {
  editable: boolean
  sourceLabel: string | null
  caption: string | null
}
export function presentField(field: Field<unknown>, ownership?: FieldOwnership, simulation = false): FieldPresentation {
  const origin = ownership?.source ?? (field.state === 'answered' ? field.provenance?.source : undefined)
  const editable = !ownership || (!ownership.authoritative && ownership.editability === 'editable' && ownership.syncStatus !== 'conflict')
  const sourceLabel = origin && origin !== 'manual' ? sourceLabels[origin] : null
  if (!ownership) return { editable, sourceLabel, caption: sourceLabel }
  const label = sourceLabels[ownership.source]
  const status = simulation ? 'Test simulation - no live synchronization' :
    `${syncLabels[ownership.syncStatus]}${ownership.lastSyncedAt ? `; last synchronized ${ownership.lastSyncedAt}` : ''}`
  return {
    editable, sourceLabel: label,
    caption: `${label}: ${status}. ${editable ? 'Local editing permitted.' : 'Read-only; managed by your company.'}`,
  }
}

export function ownershipFor(context: FieldOwnershipContext | null, fieldKey: string | null) {
  return context?.fields.find((field) => field.fieldKey === fieldKey)
}
