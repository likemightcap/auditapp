import { valueOf } from '../../domain/audit/fields'
import type { AuditJob } from '../../domain/audit/model'
import { safetyObservations } from '../../domain/options/catalogs'

export type Option = readonly [string, string]
export const testStatuses = [
  ['not_performed', 'Not Performed'], ['performed', 'Performed'], ['not_applicable', 'Not Applicable'],
  ['deferred', 'Deferred for Safety'], ['unable', 'Unable to Complete'],
] as const
export const testStages = [['initial', 'Initial / Pre-Work'], ['post_work', 'Post-Work'], ['additional', 'Additional Test']] as const

export function concernOptions(job: AuditJob): Option[] {
  return job.testing.safety.filter(record => valueOf(record.present) === true).map(record =>
    [record.id, safetyObservations.find(entry => entry.code === valueOf(record.observation))?.label ?? 'Safety observation'])
}
