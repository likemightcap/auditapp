import { useState } from 'react'
import { answered, valueOf, type Field, type Measurement } from '../../domain/audit/fields'
import { catalogs } from '../../domain/options/catalogs'
import { formatMeasurement } from '../fields/measurementFormatting'
import { newInsulation, type Insulation } from './floorFoundationModel'

type Observation = 'unanswered' | 'unknown' | 'not_observed' | 'not_applicable'
const states: { code: Observation; label: string }[] = [
  { code: 'unanswered', label: 'Not entered' }, { code: 'unknown', label: 'Unknown' },
  { code: 'not_observed', label: 'Not observed' }, { code: 'not_applicable', label: 'Not applicable' },
]
function isMeasurement(value: unknown): value is Measurement {
  return typeof value === 'object' && value !== null && 'kind' in value
}
export function OptionalField<T extends string | Measurement>({ label, value, onChange, options, unit,
  multiline = false, observations = false, onInvalid }: {
  label: string; value: Field<T>; onChange: (field: Field<T>) => void
  options?: readonly { code: string; label: string }[]
  unit?: 'sq_ft' | 'ft' | 'in' | 'r_value'
  multiline?: boolean; observations?: boolean; onInvalid?: (invalid: boolean) => void
}) {
  const [raw, setRaw] = useState<string | null>(null)
  const [invalid, setInvalid] = useState(false)
  const current = valueOf(value)
  const shown = raw !== null && !(unit && isMeasurement(current) && current.kind !== 'range' &&
    !invalid && raw.trim() && Number(raw) !== current.value) ? raw : (current === undefined ? '' : isMeasurement(current)
    ? current.kind === 'range' ? '' : String(current.value) : String(current))
  const commit = (text: string) => {
    setRaw(text)
    if (!text.trim()) { onChange({ state: 'unanswered' }); setInvalid(false); onInvalid?.(false); return }
    if (unit) {
      const number = Number(text)
      if (!Number.isFinite(number) || number < 0) { setInvalid(true); onInvalid?.(true); return }
      onChange(answered({ kind: 'exact', value: number, unit } as T))
    } else onChange(answered(text as T))
    setInvalid(false); onInvalid?.(false)
  }
  const observe = (state: Observation) => {
    setRaw(null); setInvalid(false); onInvalid?.(false)
    onChange(state === 'unanswered' ? { state } : { state, reason: '' })
  }
  const observed = unit !== undefined || observations
  const stateLabel = states.find(item => item.code === value.state)?.label ?? value.state.replaceAll('_', ' ')
  const choiceValue = value.state === 'answered' ? String(value.value) :
    value.state === 'unanswered' ? '' : `__observation:${value.state}`
  return <div className="audit-attic-association">
    <label>{label}{unit && ` (${unit === 'sq_ft' ? 'sq ft' : unit === 'r_value' ? 'R' : unit})`}
      {options ? <select value={choiceValue}
        onChange={event => event.target.value.startsWith('__observation:')
          ? observe(event.target.value.slice('__observation:'.length) as Observation)
          : event.target.value ? onChange(answered(event.target.value as T)) : observe('unanswered')}>
        <option value="">Choose...</option>{options.map(option => <option key={option.code} value={option.code}>{option.label}</option>)}
        {observed ? states.filter(state => state.code !== 'unanswered').map(state =>
          <option key={state.code} value={`__observation:${state.code}`}>{state.label}</option>)
          : value.state !== 'unanswered' && value.state !== 'answered' &&
            <option value={choiceValue} disabled>{stateLabel} (existing)</option>}
      </select> : multiline ? <textarea value={shown} onChange={event => commit(event.target.value)} /> :
        <input type="text" inputMode={unit ? 'decimal' : 'text'} value={shown}
          aria-invalid={invalid} onChange={event => commit(event.target.value)} />}
    </label>
    {unit && <select aria-label={`${label} observation`} value={value.state === 'answered' ? 'answered' : value.state}
      onChange={event => observe(event.target.value as Observation)}>
      {value.state === 'answered' && <option value="answered">Entered</option>}
      {states.map(item => <option key={item.code} value={item.code}>{item.label}</option>)}
    </select>}
    {!options && !unit && value.state !== 'answered' && value.state !== 'unanswered' &&
      <small>{stateLabel} (existing) <button type="button" className="audit-attic-link"
        onClick={() => observe('unanswered')}>Clear observation</button></small>}
    {isMeasurement(current) && current.kind === 'range' &&
      <small>Saved range: {formatMeasurement(current.lower, 'length')}–{formatMeasurement(current.upper, 'length')} {current.unit}. Enter an exact value to replace it.</small>}
    {invalid && <span role="alert">Enter a nonnegative number.</span>}
  </div>
}
export function InsulationLayers({ layers, onChange, onInvalid }: {
  layers: Insulation[]; onChange: (layers: Insulation[]) => void; onInvalid: (key: string, invalid: boolean) => void
}) {
  const update = (id: string, change: (layer: Insulation) => void) => {
    const next = structuredClone(layers)
    const layer = next.find(item => item.id === id)
    if (layer) { change(layer); onChange(next) }
  }
  return <div className="audit-ff-layers">
    {layers.map((layer, index) => <section key={layer.id} className="audit-attic-modal-layer">
      <div className="audit-attic-modal-layer-title"><h3>Insulation layer {index + 1}</h3>
        <button type="button" className="audit-attic-link"
          onClick={() => onChange(layers.filter(item => item.id !== layer.id))}>Remove layer</button></div>
      <div className="audit-attic-modal-grid">
        <OptionalField label="Insulation material" value={layer.material} options={catalogs.insulationTypes} observations
          onChange={field => update(layer.id, item => { item.material = field })} />
        <div className="audit-attic-thickness">
          <label>Thickness
            <select value={layer.thickness.state === 'answered' && layer.thickness.value.kind === 'exact' &&
              Number.isInteger(layer.thickness.value.value) && layer.thickness.value.value <= 18 &&
              layer.thickness.value.value >= 0 ? String(layer.thickness.value.value) :
                layer.thickness.state === 'unanswered' ? '' : 'exact'}
              onChange={event => {
                const raw = event.target.value
                update(layer.id, item => { item.thickness = raw === '' || raw === 'exact' ? { state: 'unanswered' } :
                  answered({ kind: 'exact', value: Number(raw), unit: 'in' }) })
              }}>
              <option value="exact">Other / Exact</option><option value="">Choose...</option>
              {Array.from({ length: 19 }, (_, value) => <option key={value} value={value}>
                {value ? `${value} in.` : 'None / 0 in.'}</option>)}
            </select>
          </label>
          <OptionalField label="Other / exact thickness" value={layer.thickness} unit="in"
            onInvalid={invalid => onInvalid(`${layer.id}-thickness`, invalid)}
            onChange={field => update(layer.id, item => { item.thickness = field as typeof item.thickness })} />
        </div>
        <OptionalField label="R-value" value={layer.rValue} unit="r_value"
          onInvalid={invalid => onInvalid(`${layer.id}-r`, invalid)}
          onChange={field => update(layer.id, item => { item.rValue = field })} />
        <div className="audit-ff-presets" aria-label="Common R-values">
          {[0, 11, 13, 15, 19, 21, 30, 38, 49, 60].map(number =>
            <button type="button" key={number} onClick={() => update(layer.id, item => {
              item.rValue = answered({ kind: 'exact', value: number, unit: 'r_value' })
            })}>R-{number}</button>)}
        </div>
        <div className="audit-attic-condition"><span>Condition</span><div role="group" aria-label="Condition">
          {['Good', 'Fair', 'Poor'].map(choice => <button key={choice} type="button"
            aria-pressed={valueOf(layer.condition)?.toLowerCase() === choice.toLowerCase()}
            onClick={() => update(layer.id, item => { item.condition = answered(choice) })}>{choice}</button>)}
        </div>
          <details className="audit-attic-condition-states"><summary>Other observations</summary>
            {(['unknown', 'not_observed', 'not_applicable'] as const).map(state =>
              <button type="button" key={state} onClick={() => update(layer.id, item => {
                item.condition = { state, reason: '' }
              })}>{state.replaceAll('_', ' ')}</button>)}
          </details>
          {layer.condition.state !== 'answered' && layer.condition.state !== 'unanswered' &&
            <small>Existing condition: {layer.condition.state.replaceAll('_', ' ')}</small>}
        </div>
        <OptionalField label="Insulation notes" value={layer.notes} multiline
          onChange={field => update(layer.id, item => { item.notes = field })} />
      </div>
    </section>)}
    <button type="button" className="audit-attic-link" onClick={() => onChange([...layers, newInsulation()])}>Add insulation layer</button>
  </div>
}
