import type { AuditJob } from '../../domain/audit/model'
import type { AuditModule } from '../../domain/validation/applicability'
import type { evaluateCompletion } from '../../domain/validation/completion'
import { validateAudit } from '../../domain/validation/validateAudit'
import { safetyObservations } from '../../domain/options/catalogs'
import { valueOf } from '../../domain/audit/fields'
import { buildingFields } from '../building/fields'
import { jobFields } from '../job-info/fields'
import type { SectionId } from '../routes'

export type Evaluation = ReturnType<typeof evaluateCompletion>
export const sectionFor = (module: AuditModule): SectionId =>
  module === 'hvac' || module === 'dhw' ? 'hvac-dhw' : module === 'utilities' ? 'job' : module

export function subsectionFor(module: AuditModule, path: string): string | undefined {
  const root = path.split('/')[1]
  switch (module) {
    case 'job': return jobFields.find(field => field.id === path)?.section ??
      (root === 'property' ? 'property' : root === 'auditMetadata' ? 'audit' : 'customer')
    case 'building': return buildingFields.find(field => field.id === path)?.section ??
      (path.startsWith('/building/foundation') ? 'foundation' : 'general')
    case 'envelope': {
      const area = path.split('/')[2]
      if (area === 'ceilings') return 'attics'
      if (area === 'foundations') return 'foundations'
      if (area === 'floors') return 'floors'
      if (area === 'walls') return 'walls'
      if (['windows', 'doors', 'skylights'].includes(area)) return 'openings'
      return undefined
    }
    case 'hvac': return root === 'distributionSystems' ? 'distribution' : path.includes('/cooling/') ? 'cooling' : 'heating'
    case 'dhw': return 'water'
    case 'testing': return /^\/testing\/(airLeakage|blowerTests|pressures)(\/|$)/.test(path) ? 'blower' :
      /^\/testing\/(caz\w*|livingSpaceCo|combustionTests|screening|combustionAppliances|zoneAssessments)(\/|$)/.test(path) ? 'caz' :
        path.includes('/ductTests') ? 'duct' : path.includes('/ventilation') ? 'ventilation' : 'safety'
  }
}

export function fieldTitle(path: string) {
  const bound = [...jobFields, ...buildingFields].find(field => field.id === path)
  if (bound) return bound.label
  const leaf = path.split('/').at(-1) ?? ''
  if (!/^[a-zA-Z]+(?:_[a-zA-Z]+)*$/.test(leaf)) return 'Assessment record'
  const text = leaf.replace(/([a-z])([A-Z])/g, '$1 $2').replaceAll('_', ' ')
  return text.charAt(0).toUpperCase() + text.slice(1)
}

export interface ReviewFinding {
  id: string; category: 'required' | 'validation' | 'safety' | 'informational'
  module: AuditModule; path: string; title: string; message: string; urgent?: boolean; blocking?: boolean
}

export function collectReviewFindings(job: AuditJob, result: Evaluation | null): ReviewFinding[] {
  const required = (result?.units ?? []).filter(unit => !unit.satisfied).map((unit): ReviewFinding => ({
    id: unit.key, category: 'required', module: unit.module, path: unit.path, blocking: true,
    title: unit.kind === 'observation' ? fieldTitle(unit.path) : unit.label,
    message: unit.applicability === 'undetermined' ? 'Resolve the controlling observation to establish applicability.' :
      unit.kind === 'evidence' ? 'Required evidence is not available in this phase.' : unit.label,
  }))
  const validation = (result?.issues ?? validateAudit(job)).filter(issue =>
    issue.ruleId !== 'required_observation' && issue.ruleId !== 'applicability_undetermined').map((issue, index): ReviewFinding => ({
    id: `${issue.ruleId}:${issue.path}:${index}`, category: issue.severity === 'info' ? 'informational' : 'validation',
    module: issue.module, path: issue.path, title: issue.severity === 'info' ? 'Assessment note' : 'Check assessment data',
    message: issue.message, blocking: result ? result.blocking.includes(issue) : issue.severity === 'error',
  }))
  const safety = job.testing.safety.filter(item => valueOf(item.present) === true)
    .map((item): ReviewFinding => ({
      id: item.id, category: 'safety', module: 'testing', path: '/testing/safety',
      title: safetyObservations.find(option => option.code === valueOf(item.observation))?.label ?? 'Safety concern',
      message: [item.details ? `${fieldTitle(item.details.source)}; ${fieldTitle(item.details.disposition).toLowerCase()}.` :
        'Recorded concern. Review the documented disposition.', valueOf(item.notes)].filter(Boolean).join(' '),
      urgent: item.details?.disposition === 'immediate' || item.details?.disposition === 'testing_stopped' ||
        valueOf(item.observation) === 'gas_leak_concern',
    }))
  for (const item of job.testing.screening) {
    if (item.leak !== 'detected' && item.leak !== 'suspected' && valueOf(item.disposition) !== 'immediate') continue
    safety.push({ id: item.id, category: 'safety', module: 'testing', path: `/testing/screening/${encodeURIComponent(item.id)}`,
      title: 'Diagnostic fuel-leak screening', message: [fieldTitle(item.leak), valueOf(item.notes)].filter(Boolean).join(' · '), urgent: true })
  }
  return [...safety.filter(item => item.urgent), ...required, ...validation, ...safety.filter(item => !item.urgent)]
}
