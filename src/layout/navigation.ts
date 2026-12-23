import type { AuditJob } from '../domain/audit/model'
import { parseAuditRoute, workspaceHref } from '../audit-shell/routes.ts'
import type { SectionId } from '../audit-shell/routes'
import { record, text, number } from '../domain/audit/schema.ts'

export const RETURN_KEY = 'audit-app-layout-return-v1'
const subsections = ['customer', 'property', 'audit', 'program', 'bills', 'household', 'concerns', 'notes'] as const
export type JobSubsection = typeof subsections[number]
const buildingSubsections = ['general', 'configuration', 'foundation', 'systems'] as const
export type BuildingSubsection = typeof buildingSubsections[number]
const envelopeSubsections = ['attics', 'walls', 'openings', 'floors', 'foundations'] as const
// Where a modeled component leads: an Envelope page and, when one exists, the record to open there.
export interface EnvelopeTarget { subsection: string; path?: string }
export interface LayoutReturn {
  jobId: string
  section?: SectionId
  subsection?: JobSubsection
  buildingSubsection?: BuildingSubsection
  envelope?: { subsection: typeof envelopeSubsections[number]; path: string }
  scrollTop: number
}
export function parseMapRoute(hash: string): { mode: 'standalone' } | { mode: 'job'; jobId: string } | { mode: 'invalid' } {
  if (!hash.startsWith('#/audit-layout')) return { mode: 'standalone' }
  const match = /^#\/audit-layout\/([^/]+)$/.exec(hash)
  if (!match) return { mode: 'invalid' }
  const route = parseAuditRoute(`#/jobs/${match[1]}`)
  return route.page === 'dashboard' && route.jobId !== 'preview' ? { mode: 'job', jobId: route.jobId } : { mode: 'invalid' }
}
export const mapHref = (jobId: string) => `./index.html#/audit-layout/${encodeURIComponent(jobId)}`
// Job documents pick up updates on their next safe document navigation, never an unsolicited reload.
export const shouldReloadForServiceWorker = (hash: string) => parseMapRoute(hash).mode === 'standalone'
export function parseLayoutReturn(value: unknown): LayoutReturn {
  const data = record(value, 'layout return')
  const jobId = text.parse(data.jobId)
  const section = data.section === undefined ? undefined : text.parse(data.section)
  const route = parseAuditRoute(`#/jobs/${encodeURIComponent(jobId)}${section === undefined ? '' : `/${section}`}`)
  if (route.page !== 'dashboard' && route.page !== 'section') throw new Error('Invalid internal return destination.')
  const subsection = data.subsection === undefined ? undefined : subsections.find((item) => item === data.subsection)
  if (data.subsection !== undefined && !subsection) throw new Error('Invalid Job subsection.')
  const buildingSubsection = data.buildingSubsection === undefined ? undefined : buildingSubsections.find(item => item === data.buildingSubsection)
  if (data.buildingSubsection !== undefined && (!buildingSubsection || section !== 'building')) throw new Error('Invalid Building subsection.')
  let envelope: LayoutReturn['envelope']
  if (data.envelope !== undefined) {
    const target = record(data.envelope, 'envelope destination')
    const page = envelopeSubsections.find(item => item === target.subsection)
    const path = text.parse(target.path)
    if (!page || section !== 'envelope' || (path && !path.startsWith('/envelope/'))) throw new Error('Invalid Envelope destination.')
    envelope = { subsection: page, path }
  }
  const scrollTop = number.parse(data.scrollTop)
  if (scrollTop < 0 || scrollTop > 10_000_000) throw new Error('Invalid return scroll position.')
  return { jobId, ...(route.page === 'section' ? { section: route.section } : {}), subsection,
    ...(buildingSubsection ? { buildingSubsection } : {}), ...(envelope ? { envelope } : {}), scrollTop }
}
export function returnHref(jobId: string, context: LayoutReturn | null) {
  return `./audit.html${workspaceHref(jobId, context?.jobId === jobId ? context.section : undefined)}`
}
export function jobLayoutLabel(job: AuditJob): string {
  return [job.property.addressLine1, job.property.city, job.property.state]
    .map((field, index) => field.state === 'answered' ? (index === 2 ? field.value.trim().toUpperCase() : field.value.trim()) : '')
    .filter(Boolean).join('-') || 'Address not entered'
}
