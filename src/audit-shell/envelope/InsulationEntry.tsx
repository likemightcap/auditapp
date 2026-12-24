import type { ReactNode } from 'react'
import { valueOf, type Field, type Measurement } from '../../domain/audit/fields'
import { insulationSchema, type AuditJob } from '../../domain/audit/model'
import { catalogs } from '../../domain/options/catalogs'
import type { ObjectReference } from '../../measurements/model'
import { useState } from 'react'
import { Icon } from '../Icon'
import { EntryGroup } from '../RecordCard'
import { ChoiceEntry, MeasureEntry, TextEntry } from '../fields/Entries'
import { MaterialField, materialName } from '../fields/IllustratedChoice'
import { formatMeasurement } from '../fields/measurementFormatting'
import { rValuePresets, spacingPresets } from './atticModel'

type Ceiling = AuditJob['envelope']['ceilings'][number]
export type InsulationLayer = Ceiling['insulation'][number]
type Framing = Ceiling['framing']
type Check = (key: string) => (invalid: boolean) => void

export const newLayer = (): InsulationLayer => ({ ...insulationSchema.create(), id: crypto.randomUUID() })
export const amount = (field: Field<Measurement> | undefined) => {
  const value = field && valueOf(field)
  return value && value.kind !== 'range' ? value.value : null
}
export function areaText(field: Field<Measurement>) {
  const value = valueOf(field)
  return !value ? null : value.kind === 'range' ? `${formatMeasurement(value.lower, 'area')}–${formatMeasurement(value.upper, 'area')} ft²` : `${formatMeasurement(value.value, 'area')} ft²`
}
// An observation such as "not observed" is an answer; only an untouched entry is missing.
export const unanswered = (field: Field<unknown> | undefined) => !field || field.state === 'unanswered'

export function framingSummary({ framing }: { framing: Framing }) {
  const size = catalogs.framingSizes.find(option => option.code === valueOf(framing.nominalSize))
  const depth = valueOf(framing.depth), apart = amount(framing.spacing)
  return [
    size && size.code !== 'other' ? size.label : depth && depth.kind !== 'range' ? `${formatMeasurement(depth.value, 'length')}${depth.unit === 'ft' ? '′' : '″'} framing` : null,
    apart !== null ? `${formatMeasurement(apart, 'length')}″ o.c.` : null,
  ].filter(Boolean).join(' · ') || null
}
export function insulationFacts(layers: readonly InsulationLayer[]) {
  const [layer] = layers, depth = amount(layer?.thickness), r = amount(layer?.rValue)
  return [
    materialName(catalogs.insulationTypes, layer && valueOf(layer.material)) ?? (layer && !unanswered(layer.material) ? `Insulation ${layer.material.state.replaceAll('_', ' ')}` : null),
    depth !== null ? `${formatMeasurement(depth, 'length')}″ deep` : null, r !== null ? `R-${formatMeasurement(r, 'rValue')}` : null,
    layers.length > 1 ? `${layers.length} saved layers` : null,
  ]
}
export function insulationMissing(layers: readonly InsulationLayer[]) {
  const [layer] = layers
  return [unanswered(layer?.material) && 'insulation type', valueOf(layer?.material ?? { state: 'unanswered' }) !== 'none' && unanswered(layer?.thickness) && 'depth']
}

const depths = [3.5, 5.5, 6, 8, 10, 12, 14, 16]
const conditions = [{ code: 'Good', label: 'Good' }, { code: 'Fair', label: 'Fair' }, { code: 'Poor', label: 'Poor' }]
export function LayerEntry({ layer, title, path, first, coverage = false, change, check }: {
  layer: InsulationLayer; title: string; path: string; first?: ReactNode; coverage?: boolean
  change: (mutate: (layer: InsulationLayer) => void) => void; check: Check
}) {
  const known = conditions.find(item => item.code.toLowerCase() === valueOf(layer.condition)?.trim().toLowerCase())
  const condition: Field<string> = known && layer.condition.state === 'answered' ? { ...layer.condition, value: known.code } : layer.condition
  const base = `${path}/insulation/${encodeURIComponent(layer.id)}`
  return <EntryGroup>
    <MaterialField value={layer.material} label={title} onChange={field => change(next => { next.material = field })} />
    <MeasureEntry label="Depth" unit="in" step={1} presets={depths} value={layer.thickness} path={`${base}/thickness`}
      onInvalid={check(`${layer.id}-depth`)} onChange={field => change(next => { next.thickness = field })} />
    {first}
    <MeasureEntry label="R-value" unit="r_value" unitLabel="R" presets={rValuePresets.map(Number)} value={layer.rValue} path={`${base}/rValue`}
      onInvalid={check(`${layer.id}-r`)} onChange={field => change(next => { next.rValue = field })} />
    {coverage && <MeasureEntry label="Coverage" unitLabel="% of wall" scalar max={100} presets={[50, 75, 100]} value={layer.coveragePercent} path={`${base}/coveragePercent`}
      onInvalid={check(`${layer.id}-coverage`)} onChange={field => change(next => { next.coveragePercent = field })} />}
    <ChoiceEntry label="Condition" options={conditions} value={condition} select={layer.condition.state === 'answered' && !known}
      onChange={field => change(next => { next.condition = field })} />
  </EntryGroup>
}
export function FramingEntry({ framing, change, check, sized = true, id }: {
  framing: Framing; change: (mutate: (framing: Framing) => void) => void; check: Check; sized?: boolean; id: string
}) {
  return <EntryGroup title="Framing">
    {sized && <ChoiceEntry label="Framing size" select options={catalogs.framingSizes} value={framing.nominalSize} onChange={field => change(next => { next.nominalSize = field })} />}
    {sized && (valueOf(framing.nominalSize) === 'other' || framing.depth.state !== 'unanswered') &&
      <MeasureEntry label="Exact framing depth" unit={valueOf(framing.depth)?.unit ?? 'in'} value={framing.depth} onInvalid={check(`${id}-framing-depth`)}
        onChange={field => change(next => { next.depth = field })} />}
    <MeasureEntry label="Framing spacing" unit="in" unitLabel="in o.c." presets={spacingPresets.map(Number)} value={framing.spacing} onInvalid={check(`${id}-framing-spacing`)}
      onChange={field => change(next => { next.spacing = field })} />
  </EntryGroup>
}
export function LayerNotes({ layers, change }: { layers: readonly InsulationLayer[]; change: (id: string, mutate: (layer: InsulationLayer) => void) => void }) {
  return <>{layers.map((layer, index) => <TextEntry key={layer.id} multiline label={layers.length > 1 ? `Insulation notes ${index + 1}` : 'Insulation notes'}
    value={layer.notes} onChange={field => change(layer.id, next => { next.notes = field })} />)}</>
}

export const sameObject = (a: ObjectReference, b: ObjectReference) => a.floorId === b.floorId && a.objectId === b.objectId
export interface MappedItem { reference: ObjectReference; name: string; detail: string }
/** Home Layout objects this record covers. One object is normally used once; reuse is a deliberate choice. */
export function MappedObjects({ legend, hint, items, selected, used, onChange }: {
  legend: string; hint?: string; items: readonly MappedItem[]; selected: readonly ObjectReference[]
  used: (reference: ObjectReference) => boolean; onChange: (selection: ObjectReference[]) => void
}) {
  const [reuse, setReuse] = useState(false)
  if (!items.length) return null
  const has = (reference: ObjectReference) => selected.some(item => sameObject(item, reference))
  const free = items.filter(item => reuse || !used(item.reference) || has(item.reference))
  const all = free.length > 0 && free.every(item => has(item.reference))
  return <fieldset className="audit-attic-mapped"><legend>{legend}</legend>
    {hint && <p className="audit-entry-note">{hint}</p>}
    {items.length > 1 && <button type="button" className="audit-attic-link" onClick={() => onChange(all ? [] : free.map(item => item.reference))}>{all ? 'Clear all' : `Select all ${free.length} available`}</button>}
    <div className="audit-attic-mapped-grid">{items.map(item => {
      const checked = has(item.reference), taken = used(item.reference)
      return <label key={`${item.reference.floorId}:${item.reference.objectId}`} className={`audit-attic-object${taken && !checked ? ' audit-attic-object-used' : ''}`}>
        <input type="checkbox" checked={checked} disabled={taken && !checked && !reuse}
          onChange={() => onChange(checked ? selected.filter(ref => !sameObject(ref, item.reference)) : [...selected, item.reference])} />
        <span>{item.name}<small>{item.detail}{taken ? ' · Used' : ''}</small></span></label>
    })}</div>
    {items.some(item => used(item.reference)) && <label className="audit-attic-reuse"><input type="checkbox" checked={reuse} onChange={event => setReuse(event.target.checked)} />
      Allow an object already used elsewhere</label>}
  </fieldset>
}
export const LayoutFact = ({ children }: { children: ReactNode }) => <span className="audit-layout-fact"><Icon name="layout" />{children}</span>
