import { useState } from 'react'
import { answered, valueOf, type Field, type Measurement } from '../../domain/audit/fields'
import type { Option } from '../../domain/options/catalogs'
import type { ObjectReference } from '../../measurements/model'
import type { AtticSnapshot } from './AtticSession'
import { ModalField } from './AtticEditorModal'
import { formatMeasurement } from '../fields/measurementFormatting'

import type { EnvelopeControls as Controls } from './envelopeFieldModel'
export function TextField({ id, label, value, update, controls }: {
  id: string; label: string; value: Field<string>; update: (field: Field<string>) => void; controls: Controls
}) {
  return <ModalField id={id} label={label} kind="text" value={value} parse={raw => raw}
    onCommit={update} observationActions={false} {...controls} />
}
export function ChoiceField<T extends string>({ id, label, value, update, options, controls }: {
  id: string; label: string; value: Field<T>; update: (field: Field<T>) => void;
  options: readonly Option[]; controls: Controls
}) {
  return <ModalField id={id} label={label} kind="option" value={value}
    parse={raw => {
      if (!options.some(option => option.code === raw)) throw new Error('Choose a listed option.')
      return raw as T
    }} options={options} onCommit={update} observationActions={false} {...controls} />
}
export function NumberField({ id, label, value, update, controls, integer = false, max }: {
  id: string; label: string; value: Field<number>; update: (field: Field<number>) => void;
  controls: Controls; integer?: boolean; max?: number
}) {
  return <ModalField id={id} label={label} kind="number" value={value}
    parse={raw => {
      const number = Number(raw)
      if (max !== undefined && number > max) throw new Error(`Enter a value no greater than ${max}.`)
      if (!raw.trim() || !Number.isFinite(number) || number < 0 || integer && !Number.isInteger(number))
        throw new Error(integer ? 'Enter a whole number of zero or more.' : 'Enter a nonnegative number.')
      return number
    }} onCommit={update} {...controls} />
}
export function MeasureField<U extends 'sq_ft' | 'ft' | 'in' | 'r_value' |
  'ratio' | 'btu_per_hour_sq_ft_deg_f'>({ id, label, value, update, unit, controls }: {
  id: string; label: string; value: Field<Measurement & { unit: U }>;
  update: (field: Field<Measurement & { unit: U }>) => void; unit: U; controls: Controls
}) {
  return <ModalField id={id} label={label} kind="number" value={value}
    parse={raw => {
      const number = Number(raw)
      if (!raw.trim() || !Number.isFinite(number) || number < 0)
        throw new Error('Enter a nonnegative measurement.')
      return { kind: 'exact' as const, value: number, unit }
    }} unit={unit === 'sq_ft' ? 'sq ft' : unit === 'r_value' ? 'R' : unit}
    format={unit === 'sq_ft' ? 'area' : unit === 'ft' || unit === 'in' ? 'length' : undefined}
    onCommit={update} {...controls} />
}
export function MapSelection({ kind, snapshot, selected, onChange, ownerId }: {
  kind: 'wall' | 'window' | 'skylight' | 'door'; snapshot: AtticSnapshot;
  selected: ObjectReference[]; onChange: (selection: ObjectReference[]) => void; ownerId: string
}) {
  const [allowReuse, setAllowReuse] = useState(false)
  const candidates = snapshot.layout?.project.floors.flatMap(floor =>
    kind === 'wall' ? floor.wallSegments.map(segment => ({
      reference: { floorId: floor.id, objectId: segment.id }, name: `Wall · ${floor.name}`,
      detail: 'Length only · wall area requires manual measurement',
    })) : floor.entities.filter(entity => entity.type === kind).map(entity => ({
      reference: { floorId: floor.id, objectId: entity.id }, name: entity.label.trim() || `${kind} · ${floor.name}`,
      detail: `From Home Layout · ${formatMeasurement(entity.width, 'length')} × ${formatMeasurement(entity.height, 'length')} ft`,
    }))) ?? []
  if (!candidates.length) return null
  const same = (left: ObjectReference, right: ObjectReference) =>
    left.floorId === right.floorId && left.objectId === right.objectId
  return <fieldset className="audit-attic-mapped">
    <legend>Home Layout {kind === 'wall' ? 'walls' : `${kind}s`}</legend>
    <p className="audit-attic-modal-note">Select matching objects. Dimensions do not establish insulation properties.</p>
    <div className="audit-attic-mapped-grid">{candidates.map(item => {
      const checked = selected.some(ref => same(ref, item.reference))
      const used = snapshot.preferences.envelopeLinks.some(link => link.recordId !== ownerId &&
        link.kind === kind && link.objects.some(ref => same(ref, item.reference)))
      return <label key={`${item.reference.floorId}:${item.reference.objectId}`}
        className={`audit-attic-object${used ? ' audit-attic-object-used' : ''}`}>
        <input type="checkbox" checked={checked} disabled={used && !allowReuse && !checked}
          onChange={event => onChange(event.target.checked ? [...selected, item.reference] :
            selected.filter(ref => !same(ref, item.reference)))} />
        <span>{item.name}<small>{item.detail}{used ? ' · Used' : ''}</small></span>
      </label>
    })}</div>
    {candidates.some(item => snapshot.preferences.envelopeLinks.some(link => link.recordId !== ownerId &&
      link.kind === kind && link.objects.some(ref => same(ref, item.reference)))) &&
      <label className="audit-attic-reuse"><input type="checkbox" checked={allowReuse}
        onChange={event => setAllowReuse(event.target.checked)} />Intentional reuse of a used object</label>}
  </fieldset>
}
export function ConditionField({ value, update }: { value: Field<string>; update: (field: Field<string>) => void }) {
  return <div className="audit-attic-condition"><span>Condition</span><div>
    {['good', 'fair', 'poor'].map(item => <button key={item} type="button"
      aria-pressed={valueOf(value) === item} onClick={() => update(answered(item))}>{item}</button>)}
  </div><button type="button" className="audit-attic-link"
    onClick={() => update({ state: 'not_observed', reason: '' })}>Not observed</button></div>
}
