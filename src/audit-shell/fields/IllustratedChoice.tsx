import type { ReactNode } from 'react'
import { valueOf, type Field } from '../../domain/audit/fields'
import { catalogs, type Option } from '../../domain/options/catalogs'
import { CheckGlyph } from '../DesignSystem'
import { Icon } from '../Icon'
import { materialSwatch } from '../illustrations'
import { observationStates } from './fieldInput'
import './illustrated-choice.css'

export interface IllustratedOption<T extends string> { code: T; label: string; image: string | null; detail?: ReactNode }

/** Selectable cards: the picture helps recognition, the label and check carry the meaning. */
export function IllustratedChoice<T extends string>({ label, options, value, onChange, size = 'assembly' }: {
  label: string; options: readonly IllustratedOption<T>[]; value: T | undefined
  onChange: (code: T) => void; size?: 'assembly' | 'equipment' | 'swatch'
}) {
  return <div className={`audit-picture-choice audit-picture-choice-${size}`} role="group" aria-label={label}>
    {options.map(option => <button key={option.code} type="button" aria-pressed={value === option.code} data-value={option.code}
      onClick={() => onChange(option.code)}>
      <span className="audit-picture-frame">{option.image ? <img src={option.image} alt="" draggable={false} /> :
        <Icon name={option.code === 'none' ? 'close' : 'more'} />}
        {value === option.code && <span className="audit-picture-check"><CheckGlyph /></span>}</span>
      <span className="audit-picture-label">{option.label}{option.detail && <small>{option.detail}</small>}</span>
    </button>)}
  </div>
}

const materialLabels: Record<string, string> = {
  fiberglass_batt: 'Fiberglass batts', blown_fiberglass: 'Blown fiberglass', spray_foam: 'Spray foam',
  rigid_foam: 'Rigid foam', mineral_wool: 'Mineral wool',
}
const materialOrder = ['fiberglass_batt', 'cellulose', 'blown_fiberglass', 'spray_foam', 'rigid_foam', 'mineral_wool', 'none', 'other']
type Material = typeof catalogs.insulationTypes[number]['code']
const materials = [...catalogs.insulationTypes].sort((a, b) => materialOrder.indexOf(a.code) - materialOrder.indexOf(b.code))
  .map((item): IllustratedOption<Material> => ({ code: item.code, label: materialLabels[item.code] ?? item.label, image: materialSwatch(item.code) }))

/** Insulation material with its texture. Selecting the current material again clears it, as with other choices. */
export function MaterialField({ value, onChange, label = 'Insulation material' }: {
  value: Field<Material>; onChange: (field: Field<Material>) => void; label?: string
}) {
  const selected = valueOf(value)
  const special = value.state !== 'answered' && value.state !== 'unanswered'
  return <div className="audit-material-field">
    <div className="audit-field-heading"><span className="audit-info-label">{label}</span>
      <ObservationMenu label={label} state={value.state} onChange={state => onChange(state === 'unanswered' ? { state } : { state, reason: '' })} /></div>
    <IllustratedChoice label={label} size="swatch" options={materials} value={selected}
      onChange={code => onChange(code === selected ? { state: 'unanswered' } :
        { state: 'answered', value: code, provenance: { source: 'manual', recordedAt: new Date().toISOString(), reference: null } })} />
    {special && <p className="audit-observation-note">Recorded as {value.state.replaceAll('_', ' ')}{'reason' in value && value.reason ? `: ${value.reason}` : ''}.</p>}
  </div>
}

type Observation = 'unanswered' | 'unknown' | 'not_observed' | 'not_applicable'
export function ObservationMenu({ label, state, onChange }: { label: string; state: string; onChange: (state: Observation) => void }) {
  return <details className="audit-observation-menu"><summary aria-label={`${label}: more options`}><Icon name="more" /></summary>
    <div role="group" aria-label={`${label}: observation options`}>
      {observationStates.map(([code, name]) => <button key={code} type="button" data-observation={code} aria-pressed={state === code}
        onClick={event => { onChange(code); event.currentTarget.closest('details')?.removeAttribute('open') }}>
        {code === 'unanswered' ? 'Clear observation' : name}</button>)}
    </div></details>
}

export function materialName(options: readonly Option[], code: string | undefined) {
  return code === undefined ? undefined : materialLabels[code] ?? options.find(item => item.code === code)?.label
}
