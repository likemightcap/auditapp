import { valueOf, type Measurement } from '../domain/audit/fields.ts'
import type { AuditJob } from '../domain/audit/model.ts'
import type { Material } from './geometry.ts'

export const assemblyPlaces = ['flat', 'slope', 'vault', 'knee', 'wall', 'garageFloor', 'crawlFloor', 'exposedFloor'] as const
export type AssemblyPlace = (typeof assemblyPlaces)[number]
export type EnvelopeSubsection = 'attics' | 'walls' | 'openings' | 'floors' | 'foundations'
export type Framing = 'joist' | 'rafter' | 'truss' | 'stud' | 'other'
export interface AuditLink {
  subsection: EnvelopeSubsection
  // The audit record to open, in the same form Review uses to open a finding.
  path?: string
}
export interface Assembly {
  title: string
  framing: Framing
  // Actual lumber depth and spacing, in inches.
  depthIn: number
  spacingIn: number
  // Null when the recorded assembly has no insulation.
  insulation: { material: Material; label: string; thicknessIn: number } | null
  // Concrete and masonry walls are drawn solid.
  solid: boolean
  framingText: string
  insulationText: string
  recorded: { framing: boolean; insulation: boolean }
  note: string
  link: AuditLink
}
export type Construction = Record<AssemblyPlace, Assembly>

const size: Record<string, number> = {
  two_by_three: 2.5, two_by_four: 3.5, two_by_six: 5.5, two_by_eight: 7.25, two_by_ten: 9.25, two_by_twelve: 11.25,
}
const insulation: Record<string, { material: Material; label: string }> = {
  fiberglass_batt: { material: 'Batt', label: 'Fiberglass batt' },
  blown_fiberglass: { material: 'Blown', label: 'Blown fiberglass' },
  cellulose: { material: 'Cellulose', label: 'Cellulose' },
  spray_foam: { material: 'SprayFoam', label: 'Spray foam' },
  rigid_foam: { material: 'RigidFoam', label: 'Rigid foam board' },
  mineral_wool: { material: 'MineralWool', label: 'Mineral wool' },
  other: { material: 'Cellulose', label: 'Other insulation' },
}
export const insulationMaterials = new Set<Material>(Object.values(insulation).map((item) => item.material))

// Shown wherever the audit has no entry yet, and always labeled as assumed.
const assumed = { depthIn: 5.5, spacingIn: 24, thicknessIn: 6 }
const places: Record<AssemblyPlace, { title: string; framing: Framing; subsection: EnvelopeSubsection }> = {
  flat: { title: 'Flat attic', framing: 'joist', subsection: 'attics' },
  slope: { title: 'Sloped ceiling', framing: 'rafter', subsection: 'attics' },
  vault: { title: 'Vaulted ceiling', framing: 'rafter', subsection: 'attics' },
  knee: { title: 'Knee wall', framing: 'stud', subsection: 'attics' },
  wall: { title: 'Exterior wall', framing: 'stud', subsection: 'walls' },
  garageFloor: { title: 'Floor over garage', framing: 'joist', subsection: 'floors' },
  crawlFloor: { title: 'Floor over unconditioned space', framing: 'joist', subsection: 'floors' },
  exposedFloor: { title: 'Exposed floor', framing: 'joist', subsection: 'floors' },
}
const framingNames: Record<Framing, string> = {
  joist: 'joists', rafter: 'rafters', truss: 'trusses', stud: 'studs', other: 'framing',
}
const num = (value: number) => String(Math.round(value * 100) / 100)

const inches = (value: Measurement | null | undefined): number | null => {
  if (!value) return null
  const amount = value.kind === 'range' ? (value.lower + value.upper) / 2 : value.value
  return Number.isFinite(amount) && amount >= 0 ? amount * (value.unit === 'ft' ? 12 : 1) : null
}
const areaOf = (record: { area: Parameters<typeof valueOf<Measurement>>[0] }) => {
  const value = valueOf(record.area)
  return !value ? 0 : value.kind === 'range' ? value.lower : value.value
}

type Row = AuditJob['envelope']['ceilings'][number] | AuditJob['envelope']['walls'][number] | AuditJob['envelope']['floors'][number]

function assemble(place: AssemblyPlace, records: Row[], collection: 'ceilings' | 'walls' | 'floors'): Assembly {
  const defaults = places[place]
  // A mapped surface can hold several recorded areas. The largest one stands for all of it.
  const record = [...records].sort((a, b) => areaOf(b) - areaOf(a))[0] as Row | undefined
  const construction = record && 'construction' in record ? valueOf(record.construction) : null
  const solid = construction === 'masonry' || construction === 'concrete'
  const type = (record && valueOf(record.framing.type)) ?? null
  const nominal = (record && valueOf(record.framing.nominalSize)) ?? null
  const depth = (record && (size[nominal ?? ''] ?? inches(valueOf(record.framing.depth)) ?? size[construction ?? ''])) || null
  const spacing = (record && inches(valueOf(record.framing.spacing))) || null
  const entries = (record?.insulation ?? []).map((item) => ({
    code: valueOf(item.material) ?? null, thickness: inches(valueOf(item.thickness)),
  }))
  const entry = entries.filter((item) => item.code !== null || item.thickness !== null)
    .sort((a, b) => (b.thickness ?? -1) - (a.thickness ?? -1))[0]
  const bare = entry?.code === 'none' || entry?.thickness === 0
  const look = insulation[entry?.code ?? 'fiberglass_batt'] ?? insulation.other
  const framing = (type as Framing | null) ?? defaults.framing
  const depthIn = Math.min(24, Math.max(1.5, depth ?? assumed.depthIn))
  const spacingIn = Math.min(48, Math.max(6, spacing ?? assumed.spacingIn))
  const thicknessIn = Math.min(30, entry?.thickness ?? assumed.thicknessIn)
  const lumber = Object.entries(size).find(([, value]) => value === depthIn)?.[0]
    .replace('two_by_', '').replace('three', '3').replace('four', '4').replace('six', '6').replace('eight', '8')
    .replace('ten', '10').replace('twelve', '12')
  const part = (value: string, known: boolean) => value + (known ? '' : ' (assumed)')
  const anyFraming = type !== null || depth !== null || spacing !== null
  const anyInsulation = entry !== undefined
  return {
    title: defaults.title,
    framing, depthIn, spacingIn, solid,
    insulation: bare || solid ? null : { ...look, thicknessIn },
    framingText: solid
      ? construction === 'masonry' ? 'Masonry' : 'Concrete'
      : !anyFraming
        ? `2×6 ${framingNames[framing]}, 24 in on center (assumed)`
        : [`${lumber ? '2×' + lumber : num(depthIn) + ' in'} ${framingNames[framing]}` +
              (depth === null ? type === null ? ' (assumed)' : ' (size assumed)' : type === null ? ' (type assumed)' : ''),
            part(`${num(spacingIn)} in on center`, spacing !== null)].join(', '),
    insulationText: solid
      ? entry && !bare ? `${look.label} recorded, location not drawn` : 'None drawn'
      : bare ? 'None'
      : !anyInsulation
        ? '6 in fiberglass batt (assumed)'
        : [part(look.label, entry.code !== null), part(`${num(thicknessIn)} in`, entry.thickness !== null)].join(', '),
    recorded: { framing: solid || anyFraming, insulation: anyInsulation },
    note: records.length > 1 ? `Largest of ${records.length} recorded areas shown` : '',
    link: { subsection: defaults.subsection,
      ...(record ? { path: `/envelope/${collection}/${encodeURIComponent(record.id)}` } : {}) },
  }
}

export function readConstruction(job: AuditJob | null): Construction {
  const ceilings = (...codes: string[]) => (job?.envelope.ceilings ?? []).filter((item) => codes.includes(valueOf(item.type) ?? ''))
  const floors = (code: string) => (job?.envelope.floors ?? []).filter((item) => valueOf(item.type) === code)
  return {
    flat: assemble('flat', ceilings('flat'), 'ceilings'),
    slope: assemble('slope', ceilings('sloped', 'roof_deck'), 'ceilings'),
    vault: assemble('vault', ceilings('vaulted'), 'ceilings'),
    knee: assemble('knee', ceilings('knee_wall'), 'ceilings'),
    wall: assemble('wall', job?.envelope.walls ?? [], 'walls'),
    garageFloor: assemble('garageFloor', floors('over_garage'), 'floors'),
    crawlFloor: assemble('crawlFloor', floors('over_crawlspace'), 'floors'),
    exposedFloor: assemble('exposedFloor', floors('cantilever'), 'floors'),
  }
}
