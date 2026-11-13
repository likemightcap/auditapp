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
  'ratio' | 'btu_per_hour_sq_ft_deg_f'>({ id, label, value, update, unit, controls, max, presets }: {
  id: string; label: string; value: Field<Measurement & { unit: U }>;
  update: (field: Field<Measurement & { unit: U }>) => void; unit: U; controls: Controls;
  max?: number; presets?: readonly { code: string; label: string }[]
}) {
  return <ModalField id={id} label={label} kind="number" value={value}
    parse={raw => {
      const number = Number(raw)
      if (!raw.trim() || !Number.isFinite(number) || number < 0)
        throw new Error('Enter a nonnegative measurement.')
      if (max !== undefined && number > max) throw new Error(`Enter a value no greater than ${max}.`)
      return { kind: 'exact' as const, value: number, unit }
    }} unit={unit === 'sq_ft' ? 'sq ft' : unit === 'r_value' ? 'R' :
      unit === 'btu_per_hour_sq_ft_deg_f' ? 'Btu/(h·ft²·°F)' : unit === 'ratio' ? undefined : unit}
    format={unit === 'sq_ft' ? 'area' : unit === 'ft' || unit === 'in' ? 'length' : undefined}
    presets={presets} buttonFirst={!presets} onCommit={update} {...controls} />
}
export function ThicknessField({ value, update }: {
  value: Field<Measurement & { unit: 'in' }>;
  update: (next: Field<Measurement & { unit: 'in' }>) => void
}) {
  const [exact, setExact] = useState(false)
  const [input, setInput] = useState('')
  const [error, setError] = useState('')
  const current = valueOf(value)
  const whole = current?.kind === 'exact' && Number.isInteger(current.value) &&
    current.value >= 0 && current.value <= 18
  const custom = exact || value.state === 'answered' && !whole
  const selection = exact ? 'exact' : whole ? String(current.value) :
    value.state === 'unanswered' ? '' : 'exact'
  return <div className="audit-attic-thickness">
    <label>Thickness (in)
      <select value={selection} onChange={event => {
        const raw = event.target.value
        setError('')
        setExact(raw === 'exact')
        setInput('')
        if (raw === '') update({ state: 'unanswered' })
        else if (raw !== 'exact') update(answered({ kind: 'exact', unit: 'in', value: Number(raw) }))
      }}>
        <option value="exact">Other / Exact</option><option value="">Choose...</option>
        {Array.from({ length: 19 }, (_, number) => <option key={number} value={number}>
          {number ? `${number} in.` : 'None / 0 in.'}</option>)}
      </select>
    </label>
    {custom && <label>Exact thickness (in)
      <input type="text" inputMode="decimal" value={exact ? input :
        current && current.kind !== 'range' ? String(current.value) : ''}
        onChange={event => {
          setExact(true)
          setInput(event.target.value)
          const number = Number(event.target.value)
          if (!event.target.value.trim() || !Number.isFinite(number) || number < 0) {
            setError('Enter a nonnegative thickness.'); return
          }
          setError('')
          update(answered({ kind: 'exact', unit: 'in', value: number }))
        }} />
    </label>}
    {error && <span role="alert">{error}</span>}
    {value.state !== 'unanswered' && value.state !== 'answered' &&
      <span className="audit-attic-modal-note">Saved observation: {value.state.replace('_', ' ')}</span>}
    {current?.kind === 'range' && <span className="audit-attic-modal-note">
      Saved range retained until you enter an exact thickness.</span>}
    <details className="audit-envelope-observation"><summary>Other observations</summary>
      {(['unanswered', 'unknown', 'not_observed', 'not_applicable'] as const).map(state =>
        <button key={state} type="button" onClick={() => {
          setExact(false); setError('')
          update(state === 'unanswered' ? { state } : { state, reason: '' })
        }}>{state.replace('_', ' ')}</button>)}
    </details>
  </div>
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
      aria-pressed={valueOf(value)?.toLowerCase() === item} onClick={() =>
        update(valueOf(value)?.toLowerCase() === item ? { state: 'unanswered' } : answered(item))}>{item}</button>)}
  </div><details className="audit-envelope-observation"><summary>Other observations</summary>
    {(['unknown', 'not_observed', 'not_applicable'] as const).map(state =>
      <button key={state} type="button" onClick={() => update({ state, reason: '' })}>
        {state.replace('_', ' ')}</button>)}
  </details>
  {value.state !== 'unanswered' && value.state !== 'answered' &&
    <small>Saved observation: {value.state.replace('_', ' ')}</small>}
  {value.state === 'answered' && !['good', 'fair', 'poor'].includes(value.value.toLowerCase()) &&
    <small>Previously recorded: {value.value}</small>}</div>
}
