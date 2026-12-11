import { answered, valueOf } from '../audit/fields.ts'
import { safetySchema, type AuditJob } from '../audit/model.ts'

// "Improper Exhaust Termination" in Testing & Safety; the finding follows the Building bath fan answers.
export const EXHAUST_TERMINATION_FINDING = 'bath_fans_unvented'
export const BATH_FAN_LINK = '/building/bathFans'

export function improperBathFans(job: Pick<AuditJob, 'building'>): number {
  const fans = job.building.bathFans
  return valueOf(fans.present) === true ? valueOf(fans.improperCount) ?? 0 : 0
}
export const isBathFanFinding = (record: AuditJob['testing']['safety'][number]) =>
  valueOf(record.observation) === EXHAUST_TERMINATION_FINDING && valueOf(record.details?.relatedRecord ?? { state: 'unanswered' }) === BATH_FAN_LINK

// Keeps the Testing & Safety finding related to the Building bath fan answers: any improperly vented fan selects it
// and a clear answer clears it again, unless the finding was recorded independently of the bath fan fields.
export function syncBathFanFinding(job: AuditJob) {
  const improper = improperBathFans(job)
  const record = job.testing.safety.find(item => valueOf(item.observation) === EXHAUST_TERMINATION_FINDING &&
    (valueOf(item.details?.relatedRecord ?? { state: 'unanswered' }) === BATH_FAN_LINK || valueOf(item.present) === true)) ??
    job.testing.safety.find(item => valueOf(item.observation) === EXHAUST_TERMINATION_FINDING)
  if (improper > 0) {
    const time = new Date().toISOString()
    if (!record) {
      const created = safetySchema.create()
      created.observation = answered(EXHAUST_TERMINATION_FINDING)
      created.present = answered(true)
      created.count = answered(improper)
      created.details = { source: 'visual', location: { state: 'unanswered' }, relatedRecord: answered(BATH_FAN_LINK),
        disposition: 'documented', createdAt: time, updatedAt: time, evidenceIds: [] }
      job.testing.safety.push(created)
      return
    }
    record.present = answered(true)
    record.count = answered(improper)
    if (!record.details) record.details = { source: 'visual', location: { state: 'unanswered' }, relatedRecord: answered(BATH_FAN_LINK),
      disposition: 'documented', createdAt: time, updatedAt: time, evidenceIds: [] }
    else if (record.details.relatedRecord.state === 'unanswered') record.details.relatedRecord = answered(BATH_FAN_LINK)
    record.details.updatedAt = time
    return
  }
  if (record && isBathFanFinding(record) && valueOf(record.present) === true) {
    record.present = answered(false)
    if (record.details) record.details.updatedAt = new Date().toISOString()
  }
}
