import type { AuditJob } from '../../domain/audit/model.ts'
import type { Field, Measurement, Provenance } from '../../domain/audit/fields.ts'
import type { Schema } from '../../domain/audit/schema.ts'
import type { Option } from '../../domain/options/catalogs.ts'
import type { AuditFieldDefinition } from './AuditFieldInput'

export type FieldValue = string | number | boolean | string[] | Measurement
export type BindingContext = { id: (slot: string) => string; provenance: Provenance }
export interface BoundField<S extends string = string> extends AuditFieldDefinition {
  section: S
  module: 'job' | 'building'
  measurementUnit?: string
  get: (job: AuditJob) => Field<FieldValue>
  set: (job: AuditJob, value: unknown, context: BindingContext) => void
}
export function binding<T extends FieldValue, S extends string>(
  id: string, label: string, section: S, kind: BoundField['kind'], schema: Schema<Field<T>>,
  get: (job: AuditJob) => Field<T>, set: (job: AuditJob, value: Field<T>, context: BindingContext) => void,
  options?: readonly Option[], module: BoundField['module'] = 'job',
): BoundField<S> {
  return {
    id, label, section, kind, module, get, set: (job, value, context) => set(job, schema.parse(value), context), options,
    observationOptions: section === 'household' || section === 'bills' || section === 'concerns',
    unknownChoice: section === 'bills' || section === 'household' || section === 'concerns' || kind === 'boolean',
  }
}
