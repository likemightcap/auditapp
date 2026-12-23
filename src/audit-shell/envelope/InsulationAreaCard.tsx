import { useState } from 'react'
import { answered, valueOf, type Field, type Measurement } from '../../domain/audit/fields'
import { insulationSchema, type AuditJob } from '../../domain/audit/model'
import { catalogs } from '../../domain/options/catalogs'
import { RecordRequirement } from '../DesignSystem'
import { Icon } from '../Icon'
import { CounterInput } from '../fields/InputControls'
import { isNumericInput, type InputCell } from '../fields/fieldInput'
import { formatMeasurement } from '../fields/measurementFormatting'
import { MaterialField, materialName } from '../fields/IllustratedChoice'
import { materialSwatch } from '../illustrations'
import type { AtticSession } from './AtticSession'

type Ceiling = AuditJob['envelope']['ceilings'][number]
const provenance = () => ({ source: 'manual' as const, recordedAt: new Date().toISOString(), reference: null })

/** Commits on every step and after typing; typed text that is not a number stays visible with its error. */
function QuickMeasure({ label, suffix, value, step, onCommit }: {
  label: string; suffix: string; value: Field<Measurement>; step?: number
  onCommit: (value: number | null) => void
}) {
  const [raw, setRaw] = useState<string | null>(null)
  const saved = valueOf(value)
  const invalid = raw !== null && raw.trim() !== '' && (!isNumericInput(raw) || Number(raw) < 0)
  const range = saved?.kind === 'range'
  const text = raw ?? (saved && saved.kind !== 'range' ? String(saved.value) : '')
  const cell: InputCell = { state: text.trim() ? 'answered' : 'unanswered', input: text, reason: '' }
  const commit = (input: string) => {
    if (!input.trim()) onCommit(null)
    else if (isNumericInput(input) && Number(input) >= 0) onCommit(Number(input))
    else return
    setRaw(null)
  }
  const props = { 'aria-label': label, inputMode: 'decimal' as const, value: text, 'aria-invalid': invalid,
    placeholder: range ? `${saved.lower}–${saved.upper}` : value.state === 'unanswered' ? '–' : value.state.replaceAll('_', ' '),
    onChange: (event: React.ChangeEvent<HTMLInputElement>) => setRaw(event.target.value),
    onBlur: () => { if (raw !== null && !(range && !raw.trim())) commit(raw) },
    onKeyDown: (event: React.KeyboardEvent<HTMLInputElement>) => { if (event.key === 'Enter') event.currentTarget.blur() } }
  return <div className="audit-quick-measure"><span className="audit-info-label" aria-hidden="true">{label}</span>
    {step ? <CounterInput label={label} cell={cell} step={step} unit={suffix} inputProps={props}
      onChange={next => { setRaw(null); commit(String(next.input)) }} /> :
      <span className="audit-control-with-unit"><input type="text" {...props} /><span>{suffix}</span></span>}
    {invalid && <span className="audit-field-error" role="alert">Enter a nonnegative number.</span>}
  </div>
}

export function framingSummary(ceiling: Pick<Ceiling, 'framing'>) {
  const { type, nominalSize, depth, spacing } = ceiling.framing
  const size = catalogs.framingSizes.find(option => option.code === valueOf(nominalSize))
  const exact = valueOf(depth), apart = valueOf(spacing)
  const unitName = exact?.unit === 'ft' ? '′' : '″'
  return [
    [size && size.code !== 'other' ? size.label : exact && exact.kind !== 'range' ? `${formatMeasurement(exact.value, 'length')}${unitName}` : null,
      catalogs.framingTypes.find(option => option.code === valueOf(type))?.label.toLowerCase()].filter(Boolean).join(' ') || null,
    apart && apart.kind !== 'range' ? `${formatMeasurement(apart.value, 'length')}″ o.c.` : null,
  ].filter(Boolean).join(' · ') || null
}

export function InsulationAreaCard({ ceiling, title, open, toggle, session, edit }: {
  ceiling: Ceiling; title: string; open: boolean; toggle: () => void; session: AtticSession; edit: () => void
}) {
  const path = `/envelope/ceilings/${encodeURIComponent(ceiling.id)}`
  const layer = ceiling.insulation[0]
  const layered = ceiling.insulation.length > 1
  const change = (mutate: (record: Ceiling) => void) => session.edit(job => {
    const record = job.envelope.ceilings.find(item => item.id === ceiling.id)
    if (!record) throw new Error('This insulation area was removed. Review the latest audit.')
    mutate(record)
  })
  const firstLayer = (record: Ceiling) => {
    if (!record.insulation.length) record.insulation.push({ ...insulationSchema.create(), id: crypto.randomUUID() })
    return record.insulation[0]
  }
  const area = valueOf(ceiling.area), thickness = layer && valueOf(layer.thickness), rValue = layer && valueOf(layer.rValue)
  const material = layer && valueOf(layer.material)
  const swatch = materialSwatch(material)
  const facts = [
    area ? area.kind === 'range' ? `${formatMeasurement(area.lower, 'area')}–${formatMeasurement(area.upper, 'area')} ft²` : `${formatMeasurement(area.value, 'area')} ft²` : 'Area not entered',
    `${materialName(catalogs.insulationTypes, material) ?? 'Insulation not recorded'}${layered ? ` · ${ceiling.insulation.length} layers` : ''}`,
    thickness && thickness.kind !== 'range' ? `${formatMeasurement(thickness.value, 'length')}″` : null,
    rValue && rValue.kind !== 'range' ? `R-${formatMeasurement(rValue.value, 'rValue')}` : null,
    framingSummary(ceiling),
  ].filter(Boolean)
  return <section className="audit-insulation-area" data-open={open} aria-label={title}>
    <div className="audit-insulation-heading">
      <button type="button" className="audit-insulation-toggle" aria-expanded={open} onClick={toggle}>
        {!open && swatch && <img src={swatch} alt="" />}
        <span><strong>{title}</strong>{!open && <small>{facts.join(' · ')}</small>}</span>
        <Icon name={open ? 'chevron-up' : 'chevron-down'} />
      </button>
      <RecordRequirement path={path} />
      <button type="button" className="audit-button audit-button-secondary audit-insulation-edit" data-review-record={path} onClick={edit}>
        <Icon name="edit" />Details</button>
    </div>
    {open && (layered ? <p className="audit-attic-muted">{facts.join(' · ')}. This area has several saved layers; open Details to edit each one.</p> : <>
      <MaterialField value={layer?.material ?? { state: 'unanswered' }} label="Insulation"
        onChange={field => change(record => { firstLayer(record).material = field })} />
      <div className="audit-insulation-quick">
        <QuickMeasure label="Depth" suffix="in" step={1} value={layer?.thickness ?? { state: 'unanswered' }}
          onCommit={value => change(record => { firstLayer(record).thickness = value === null ? { state: 'unanswered' } : answered({ kind: 'exact', value, unit: 'in' }, provenance()) })} />
        <QuickMeasure label="Area" suffix="ft²" value={ceiling.area}
          onCommit={value => change(record => { record.area = value === null ? { state: 'unanswered' } : answered({ kind: 'exact', value, unit: 'sq_ft' }, provenance()) })} />
        <dl className="audit-insulation-facts">
          <div><dt>R-value</dt><dd>{rValue && rValue.kind !== 'range' ? `R-${formatMeasurement(rValue.value, 'rValue')}` : 'Not entered'}</dd></div>
          <div><dt>Framing</dt><dd>{framingSummary(ceiling) ?? 'Not entered'}</dd></div>
          {layer && valueOf(layer.condition) && <div><dt>Condition</dt><dd>{valueOf(layer.condition)}</dd></div>}
        </dl>
      </div>
    </>)}
  </section>
}
