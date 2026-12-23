import { useState } from 'react'
import { answered, valueOf, type Field, type Measurement } from '../../domain/audit/fields'
import { catalogs } from '../../domain/options/catalogs'
import { formatMeasurement } from '../fields/measurementFormatting'
import { MaterialField } from '../fields/IllustratedChoice'
import { spacingPresets } from './atticModel'
import { newInsulation, type Floor, type Insulation } from './floorFoundationModel'

type Observation = 'unanswered' | 'unknown' | 'not_observed' | 'not_applicable'
const states: { code: Observation; label: string }[] = [
  { code: 'unanswered', label: 'Clear' }, { code: 'unknown', label: 'Unknown' },
  { code: 'not_observed', label: 'Not observed' }, { code: 'not_applicable', label: 'Not applicable' },
]
function isMeasurement(value: unknown): value is Measurement {
  return typeof value === 'object' && value !== null && 'kind' in value
}
export function OptionalField<T extends string | Measurement>({ label, value, onChange, options, unit,
  multiline = false, observations = false, onInvalid, presets, allowUnknown = false,
  placeholder, preferSelect = false }: {
  label: string; value: Field<T>; onChange: (field: Field<T>) => void
  options?: readonly { code: string; label: string }[]
  unit?: 'sq_ft' | 'ft' | 'in' | 'r_value'
  multiline?: boolean; observations?: boolean; onInvalid?: (invalid: boolean) => void
  presets?: readonly { code: string; label: string }[]
  allowUnknown?: boolean; placeholder?: string; preferSelect?: boolean
}) {
  const [raw, setRaw] = useState<string | null>(null)
  const [invalid, setInvalid] = useState(false)
  const current = valueOf(value)
  const [exactInput, setExactInput] = useState(() => presets !== undefined && current !== undefined &&
    isMeasurement(current) && current.kind !== 'range' &&
    !presets.some(item => Number(item.code) === current.value))
  const keepRaw = invalid || (current === undefined ? raw === '' :
    isMeasurement(current) ? current.kind !== 'range' && Number(raw) === current.value : raw === current)
  const shown = raw !== null && keepRaw ? raw : (current === undefined ? '' : isMeasurement(current)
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
  const stateLabel = states.find(item => item.code === value.state)?.label ?? value.state.replaceAll('_', ' ')
  const choiceValue = value.state === 'answered' ? String(value.value) : ''
  const compact = options && !preferSelect && (options.length <= 5 || options === catalogs.framingSizes)
  const special = value.state !== 'answered' && value.state !== 'unanswered'
  const chooseState = (state: Observation) => { if (state !== value.state) observe(state) }
  const measurementPreset = unit && current && isMeasurement(current) && current.kind !== 'range'
    ? presets?.find(item => Number(item.code) === current.value)?.code : undefined
  return <div className="audit-attic-association">
    <label>{label}{unit && ` (${unit === 'sq_ft' ? 'sq ft' : unit === 'r_value' ? 'R' : unit})`}
      {options && !compact ? <select value={special ? value.state : choiceValue}
        onChange={event => {
          const selection = event.target.value
          if (selection === 'unanswered' || selection === 'not_observed' || selection === 'unknown' ||
            selection === 'not_applicable') chooseState(selection)
          else onChange(answered(selection as T))
        }}>
        <option value="">Choose...</option>{options.map(option => <option key={option.code} value={option.code}>{option.label}</option>)}
        {observations && <option value="not_observed">Not observed</option>}
        {allowUnknown && <option value="unknown">{label === 'Slab insulation' ? 'Unknown' : "Don't know"}</option>}
        {special && value.state !== 'not_observed' && !(allowUnknown && value.state === 'unknown') &&
          <option value={value.state}>{stateLabel}</option>}
      </select> : !options && (multiline ? <textarea value={shown} onChange={event => commit(event.target.value)} /> :
        (!presets || exactInput) &&
        <span className={unit ? 'audit-control-with-unit' : undefined}>
          <input type="text" inputMode={unit ? 'decimal' : 'text'} value={shown} placeholder={placeholder}
            aria-invalid={invalid} onChange={event => commit(event.target.value)} />
          {unit && <span aria-hidden="true">{unit === 'sq_ft' ? 'sq ft' : unit === 'r_value' ? 'R' : unit}</span>}
        </span>)}
    </label>
    {presets && <div className="audit-ff-choice" role="group" aria-label={`${label} presets`}>
      {presets.map(item => <button key={item.code} type="button" aria-pressed={!exactInput && measurementPreset === item.code}
        onClick={() => { setExactInput(false); commit(item.code) }}>{item.label}</button>)}
      <button type="button" aria-pressed={exactInput} onClick={() => setExactInput(true)}>Other / Exact</button>
    </div>}
    {compact && <div className="audit-ff-choice" role="group" aria-label={label}>
      {options.map(option => <button key={option.code} type="button" aria-pressed={choiceValue === option.code}
        onClick={() => { setRaw(null); onChange(answered(option.code as T)) }}>{option.label}</button>)}
      {observations && <button type="button" className="audit-ff-observe-choice"
        aria-pressed={value.state === 'not_observed'}
        onClick={() => chooseState('not_observed')}>Not observed</button>}
      {allowUnknown && <button type="button" aria-pressed={value.state === 'unknown'}
        onClick={() => chooseState('unknown')}>{label === 'Slab insulation' ? 'Unknown' : "Don't know"}</button>}
    </div>}
    {unit && value.state !== 'not_observed' && <button type="button" className="audit-ff-observe"
      onClick={() => chooseState('not_observed')}>Not observed</button>}
    {special && <label className="audit-ff-observation">{stateLabel}
      <select aria-label={`${label} observation`} value={value.state} onChange={event => chooseState(event.target.value as Observation)}>
        {states.map(item => <option key={item.code} value={item.code}>{item.label}</option>)}
      </select>
    </label>}
    {isMeasurement(current) && current.kind === 'range' &&
      <small>Saved range: {formatMeasurement(current.lower, 'length')}–{formatMeasurement(current.upper, 'length')} {current.unit}. Enter an exact value to replace it.</small>}
    {invalid && <span role="alert">Enter a nonnegative number.</span>}
  </div>
}
export function FramingFields({ framing, onChange, onInvalid }: {
  framing: Floor['framing']
  onChange: (change: (framing: Floor['framing']) => void) => void
  onInvalid: (field: 'depth' | 'spacing', invalid: boolean) => void
}) {
  return <>
    <OptionalField label="Framing type" value={framing.type} options={catalogs.framingTypes} observations
      onChange={field => onChange(item => { item.type = field })} />
    <OptionalField label="Framing depth" value={framing.nominalSize} options={catalogs.framingSizes} observations
      onChange={field => { onInvalid('depth', false); onChange(item => { item.nominalSize = field }) }} />
    {(valueOf(framing.nominalSize) === 'other' || framing.depth.state !== 'unanswered') &&
      <OptionalField label="Exact framing depth" value={framing.depth} unit="in"
        onInvalid={invalid => onInvalid('depth', invalid)}
        onChange={field => onChange(item => { item.depth = field })} />}
    <OptionalField label="Framing spacing" value={framing.spacing} unit="in"
      presets={spacingPresets.map(code => ({ code, label: `${code} in. o.c.` }))}
      onInvalid={invalid => onInvalid('spacing', invalid)}
      onChange={field => onChange(item => { item.spacing = field })} />
  </>
}
export function InsulationLayers({ layers, onChange, onInvalid, singleConfiguration = false }: {
  layers: Insulation[]; onChange: (layers: Insulation[]) => void; onInvalid: (key: string, invalid: boolean) => void
  singleConfiguration?: boolean
}) {
  const update = (id: string, change: (layer: Insulation) => void) => {
    const next = structuredClone(layers)
    const layer = next.find(item => item.id === id)
    if (layer) { change(layer); onChange(next) }
  }
  return <div className="audit-ff-layers">
    {layers.map((layer, index) => <section key={layer.id} className="audit-attic-modal-layer">
      <div className="audit-attic-modal-layer-title"><h3>{layers.length > 1 ? `Insulation layer ${index + 1}` : 'Insulation'}</h3>
        {!singleConfiguration && <button type="button" className="audit-attic-link"
          onClick={() => onChange(layers.filter(item => item.id !== layer.id))}>Remove layer</button>}</div>
      <div className="audit-attic-modal-grid">
        <MaterialField value={layer.material} onChange={field => update(layer.id, item => { item.material = field })} />
        <ThicknessField layer={layer} update={change => update(layer.id, change)}
          onInvalid={invalid => onInvalid(`${layer.id}-thickness`, invalid)} />
        <OptionalField label="R-value" value={layer.rValue} unit="r_value"
          onInvalid={invalid => onInvalid(`${layer.id}-r`, invalid)}
          onChange={field => update(layer.id, item => { item.rValue = field })} />
        <div className="audit-ff-presets" aria-label="Common R-values">
          {[0, 11, 13, 15, 19, 21, 30, 38, 49, 60].map(number =>
            <button type="button" key={number} onClick={() => {
              onInvalid(`${layer.id}-r`, false)
              update(layer.id, item => { item.rValue = answered({ kind: 'exact', value: number, unit: 'r_value' }) })
            }}>R-{number}</button>)}
        </div>
        <div className="audit-attic-condition"><span>Condition</span><div role="group" aria-label="Condition">
          {['Good', 'Fair', 'Poor'].map(choice => <button key={choice} type="button"
            aria-pressed={valueOf(layer.condition)?.toLowerCase() === choice.toLowerCase()}
            onClick={() => update(layer.id, item => { item.condition = answered(choice) })}>{choice}</button>)}
          <button type="button" aria-pressed={layer.condition.state === 'not_observed'}
            onClick={() => update(layer.id, item => { item.condition = { state: 'not_observed', reason: '' } })}>
            Not observed</button>
        </div>
          {layer.condition.state !== 'answered' && layer.condition.state !== 'unanswered' &&
            <label className="audit-ff-observation">Existing condition
              <select aria-label="Condition observation" value={layer.condition.state}
                onChange={event => update(layer.id, item => {
                  const state = event.target.value
                  item.condition = state === 'unanswered' ? { state } :
                    { state: state as 'unknown' | 'not_observed' | 'not_applicable', reason: '' }
                })}>
                {states.map(item => <option key={item.code} value={item.code}>{item.label}</option>)}
              </select>
            </label>}
        </div>
        <OptionalField label="Insulation notes" value={layer.notes} multiline
          onChange={field => update(layer.id, item => { item.notes = field })} />
      </div>
    </section>)}
    {(!singleConfiguration || layers.length === 0) &&
      <button type="button" className="audit-attic-link" onClick={() => onChange([...layers, newInsulation()])}>
        Add insulation{singleConfiguration ? '' : ' layer'}</button>}
  </div>
}

function ThicknessField({ layer, update, onInvalid }: {
  layer: Insulation; update: (change: (layer: Insulation) => void) => void
  onInvalid: (invalid: boolean) => void
}) {
  const preset = layer.thickness.state === 'answered' && layer.thickness.value.kind === 'exact' &&
    Number.isInteger(layer.thickness.value.value) && layer.thickness.value.value <= 18 &&
    layer.thickness.value.value >= 0 ? String(layer.thickness.value.value) : ''
  const [exact, setExact] = useState(layer.thickness.state === 'answered' && !preset)
  return <div className="audit-attic-thickness">
    <label>Thickness
      <select value={exact ? 'exact' : preset} onChange={event => {
        const selected = event.target.value
        setExact(selected === 'exact')
        if (selected !== 'exact') {
          onInvalid(false)
          update(item => { item.thickness = selected === '' ? { state: 'unanswered' } :
            answered({ kind: 'exact', value: Number(selected), unit: 'in' }) })
        }
      }}>
        <option value="exact">Other / Exact</option><option value="">Choose...</option>
        {Array.from({ length: 19 }, (_, value) => <option key={value} value={value}>
          {value ? `${value} in.` : 'None / 0 in.'}</option>)}
      </select>
    </label>
    {exact && <OptionalField label="Exact thickness" value={layer.thickness} unit="in"
      onInvalid={onInvalid} onChange={field => update(item => { item.thickness = field })} />}
  </div>
}
