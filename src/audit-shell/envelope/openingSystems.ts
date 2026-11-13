import { valueOf } from '../../domain/audit/fields.ts'
import type { AuditJob } from '../../domain/audit/model.ts'
import { catalogs } from '../../domain/options/catalogs.ts'
import type { AtticSnapshot } from './AtticSession.ts'
import type { OpeningKind } from './openingArea.ts'

type Opening = AuditJob['envelope']['windows'][number] | AuditJob['envelope']['doors'][number]
const labels = { windows: 'Windows', skylights: 'Skylights', doors: 'Doors' } as const

export function mappedOpeningCount(snapshot: Pick<AtticSnapshot, 'layout' | 'map'>, kind: OpeningKind): number | null {
  const { layout, map } = snapshot
  if (!layout || !map || layout.id !== map.source.layoutId ||
    layout.revision !== map.source.layoutRevision || layout.jobId !== map.source.jobId) return null
  if (kind === 'doors') return null
  if (kind === 'windows') return map.mapReport.totals.totalWindowCount
  return layout.project.floors.reduce((sum, floor) =>
    sum + floor.entities.filter(entity => entity.type === 'skylight').length, 0)
}

export function openingTitle(kind: OpeningKind, opening: Opening): string {
  const parts = 'glazing' in opening
    ? [catalogs.glazingTypes.find(option => option.code === valueOf(opening.glazing))?.label,
      catalogs.frameTypes.find(option => option.code === valueOf(opening.frame))?.label]
    : [catalogs.doorTypes.find(option => option.code === valueOf(opening.type))?.label,
      catalogs.glassCoverage.find(option => option.code === valueOf(opening.glassCoverage))?.label]
  const description = parts.filter(Boolean).join(' / ')
  const count = valueOf(opening.count)
  return `${description ? `${description} — ` : ''}${count === undefined ? '' : `${count} `}${labels[kind]}`.trim()
}

export function openingCountSummary(records: readonly Opening[], mapped: number | null) {
  const counts = records.map(record => valueOf(record.count))
  const recorded = counts.reduce<number>((total, count) => total + (count ?? 0), 0)
  return { recorded, complete: counts.every(count => count !== undefined),
    difference: mapped === null || counts.some(count => count === undefined) ? null : recorded - mapped }
}
