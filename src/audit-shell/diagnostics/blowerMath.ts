import { valueOf } from '../../domain/audit/fields.ts'
import type { AuditJob } from '../../domain/audit/model.ts'

type Test = AuditJob['testing']['blowerTests'][number]
export function blowerResult(test: Test) {
  const pressure = valueOf(test.pressure)
  const flow = valueOf(test.airflow)
  const normalized = valueOf(test.normalizedCfm50)
  const volume = valueOf(test.volume)
  const measured50 = pressure?.kind === 'exact' && Math.abs(pressure.value) === 50 &&
    flow?.kind === 'exact' && flow.value > 0
  const supportedEstimate = normalized && normalized.kind !== 'range' && normalized.value > 0 &&
    Boolean(valueOf(test.normalizationReference)?.trim())
  if (test.status !== 'performed') return null
  const cfm50 = measured50 ? flow.value : supportedEstimate ? normalized.value : null
  if (cfm50 === null) return null
  const result = volume?.kind === 'exact' && volume.unit === 'cu_ft' && volume.value > 0 ? cfm50 / volume.value * 60 : null
  return { cfm50, source: measured50 ? 'measured' : 'estimated', ach50: result !== null && Number.isFinite(result) ? result : null }
}
