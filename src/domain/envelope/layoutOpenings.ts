import { answered, valueOf, type Field, type Provenance } from '../audit/fields.ts'
import { doorSchema, windowSchema, type AuditJob } from '../audit/model.ts'
import { catalogs } from '../options/catalogs.ts'
import { doorGroups, windowGroups, type DoorGroup, type WindowGroup } from '../../shared/openings.ts'
import type { Project } from '../../types.ts'

type Glazing = typeof catalogs.glazingTypes[number]['code']
type Frame = typeof catalogs.frameTypes[number]['code']
type DoorType = typeof catalogs.doorTypes[number]['code']
type GlassCoverage = typeof catalogs.glassCoverage[number]['code']
type Window = AuditJob['envelope']['windows'][number]
type Door = AuditJob['envelope']['doors'][number]

interface Managed { id: string; layoutSource: Field<string>; count: Field<number> }
interface Rules<R extends Managed, G extends { key: string }> {
  prefix: string
  create: () => R
  // A hand-entered record with the same properties is adopted instead of duplicated.
  matches: (record: R, group: G) => boolean
  same: (record: R, group: G) => boolean
  apply: (record: R, group: G, provenance: Provenance) => void
}

function reconcile<R extends Managed, G extends { key: string; count: number }>(
  records: R[], groups: readonly G[], rules: Rules<R, G>, recordedAt: string,
): boolean {
  let changed = false
  const claimed = new Set<R>()
  const targets = new Map<G, R>()
  for (const group of groups) {
    const record = records.find(item => !claimed.has(item) && valueOf(item.layoutSource) === group.key)
    if (record) { claimed.add(record); targets.set(group, record) }
  }
  for (const group of groups) {
    if (targets.has(group)) continue
    const record = records.find(item => !claimed.has(item) && item.layoutSource.state === 'unanswered' && rules.matches(item, group))
    if (record) { claimed.add(record); targets.set(group, record) }
  }
  const kept = records.filter(item => valueOf(item.layoutSource) === undefined || claimed.has(item))
  if (kept.length !== records.length) { changed = true; records.splice(0, records.length, ...kept) }
  for (const group of groups) {
    const provenance: Provenance = { source: 'map_geometry', recordedAt, reference: `Home Layout group ${group.key}` }
    let record = targets.get(group)
    if (!record) {
      record = rules.create()
      record.id = `${rules.prefix}-${group.key.replaceAll('/', '-')}`
      records.push(record)
    } else if (rules.same(record, group)) continue
    rules.apply(record, group, provenance)
    changed = true
  }
  return changed
}

const windowRules: Rules<Window, WindowGroup> = {
  prefix: 'layout-window',
  create: () => windowSchema.create(),
  matches: (record, group) => valueOf(record.glazing) === group.glazing && valueOf(record.frame) === group.frame,
  same: (record, group) => valueOf(record.layoutSource) === group.key && valueOf(record.glazing) === group.glazing &&
    valueOf(record.frame) === group.frame && valueOf(record.count) === group.count,
  apply: (record, group, provenance) => {
    record.layoutSource = answered(group.key)
    record.glazing = answered(group.glazing as Glazing, provenance)
    record.frame = answered(group.frame as Frame, provenance)
    record.count = answered(group.count, provenance)
  },
}
const doorRules: Rules<Door, DoorGroup> = {
  prefix: 'layout-door',
  create: () => doorSchema.create(),
  matches: (record, group) => valueOf(record.type) === group.type && valueOf(record.glassCoverage) === group.glassCoverage,
  same: (record, group) => valueOf(record.layoutSource) === group.key && valueOf(record.type) === group.type &&
    valueOf(record.glassCoverage) === group.glassCoverage && valueOf(record.count) === group.count,
  apply: (record, group, provenance) => {
    record.layoutSource = answered(group.key)
    record.type = group.type ? answered(group.type as DoorType, provenance) : { state: 'unanswered' }
    record.glassCoverage = group.glassCoverage ? answered(group.glassCoverage as GlassCoverage, provenance) : { state: 'unanswered' }
    record.count = answered(group.count, provenance)
  },
}

export const isLayoutManaged = (record: { layoutSource: Field<string> }) => record.layoutSource.state === 'answered'

// Makes the audit's Window Types and Door Types follow the openings placed in Home Layout: one type per distinct
// glazing/frame (or door type/glass) combination, with its count. Detail fields the auditor entered are kept.
// Returns whether the job changed.
export function syncLayoutOpenings(job: AuditJob, project: Pick<Project, 'floors'> | null, recordedAt: string): boolean {
  if (!project) return false
  const windows = reconcile(job.envelope.windows, windowGroups(project), windowRules, recordedAt)
  const doors = reconcile(job.envelope.doors, doorGroups(project), doorRules, recordedAt)
  return windows || doors
}
