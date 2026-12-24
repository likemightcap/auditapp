import { useId, useState, type FormEvent, type ReactNode } from 'react'
import { SegmentedChoice } from '../fields/InputControls'
import { answered, valueOf, type Field, type Measurement } from '../../domain/audit/fields'
import { ModalHeading } from '../DesignSystem'
import { Icon } from '../Icon'
import { useEditingDialog } from '../useEditingDialog'
import { testStages, testStatuses, type Option } from './diagnosticOptions'
type Test = {
  status: typeof testStatuses[number][0]; stage: typeof testStages[number][0]; date: Field<string>;
  method: Field<string>; reason: Field<string>; notes: Field<string>;
}
export function Choice<T extends string>({ label, value, options, set }: {
  label: string; value: T; options: readonly (readonly [T, string])[]; set: (value: T) => void
}) {
  const group = useId()
  const visible = options.filter(([id]) => id !== '')
  const empty = options.find(([id]) => id === '')
  if (visible.length <= 4 && visible.every(([, text]) => text.length <= 24)) return <div className="audit-diagnostic-choice"><span className="audit-info-label">{label}</span>
    <SegmentedChoice id={group} label={label} value={value} clearSelected={Boolean(empty)} choices={visible.map(([code, text]) => ({ code, label: text }))}
      onChange={next => { const selected = next === 'unanswered' ? empty : options.find(([id]) => id === next); if (selected) set(selected[0]) }} /></div>
  return <label>{label}<select value={value} onChange={event => {
    const selected = options.find(([id]) => id === event.currentTarget.value)
    if (selected) set(selected[0])
  }}>{options.map(([id, text]) => <option key={id} value={id}>{text}</option>)}</select></label>
}
export function Text({ label, field, set, type, multiline = false, required = false }: {
  label: string; field: Field<string>; set: (field: Field<string>) => void; type?: 'date'; multiline?: boolean; required?: boolean
}) {
  const value = valueOf(field) ?? ''
  const update = (next: string) => set(next ? answered(next) : { state: 'unanswered' })
  return <label>{label}{multiline ? <textarea rows={2} value={value} required={required} onChange={event => update(event.currentTarget.value)} /> :
    <input type={type ?? 'text'} value={value} required={required} onChange={event => update(event.currentTarget.value)} />}</label>
}
export function Linked({ label, field, set, options, required = false }: {
  label: string; field: Field<string>; set: (field: Field<string>) => void; options: readonly Option[]; required?: boolean
}) {
  const current = valueOf(field)
  return <label>{label}<select required={required} value={current ?? ''} onChange={event =>
    set(event.currentTarget.value ? answered(event.currentTarget.value) : { state: 'unanswered' })}>
    <option value="">Select...</option>
    {current && !options.some(([id]) => id === current) && <option value={current}>Previously linked record (unavailable)</option>}
    {options.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></label>
}
type Numeric<U extends string> = Extract<Measurement, { value: number }> & { unit: U }
const unitLabels: Record<string, string> = { cu_ft: 'cu ft', sq_ft: 'sq ft', pa: 'Pa', ppm: 'ppm', cfm: 'CFM',
  percent: '%', deg_f: '°F', deg_c: '°C', percent_lel: '% LEL', percent_volume: '% by volume', watts: 'W', seconds: 's' }
export function Reading<U extends string>({ label, field, units, set, signed = false, max, source = 'measured', required = false }: {
  label: string; field: Field<Measurement & { unit: U }>; units: readonly [U, ...U[]]; set: (field: Field<Numeric<U>>) => void
  signed?: boolean; max?: number; source?: 'measured' | 'manual' | 'imported'; required?: boolean
}) {
  const value = valueOf(field)
  const [unit, setUnit] = useState<U>(value?.unit ?? units[0])
  const raw = value && 'value' in value ? String(value.value) : ''
  const sync = (text: string, nextUnit: U) => {
    if (!text) { set({ state: 'unanswered' }); return }
    const parsed = Number(text)
    if (Number.isFinite(parsed)) set(answered({ kind: source === 'imported' ? 'estimate' : 'exact', unit: nextUnit, value: parsed },
      { source, recordedAt: new Date().toISOString(), reference: null }))
  }
  const id = useId()
  const nonzero = raw !== '' && Number(raw) !== 0
  return <div className="audit-test-reading"><label htmlFor={id}>{label}</label>
    <div className="audit-test-reading-row">
      {/* Tablet number pads often have no minus key. */}
      {signed && <button type="button" aria-label={`${label}: switch between positive and negative`} disabled={!nonzero} onClick={() => sync(String(-Number(raw)), unit)}>±</button>}
      <span className="audit-control-with-unit"><ReadingInput id={id} raw={raw} unit={unit} sync={sync} min={signed ? undefined : 0}
        max={max} required={required} />{units.length === 1 && <span aria-hidden="true">{unitLabels[unit] ?? unit}</span>}</span>
    </div>
    {units.length > 1 && <span className="audit-test-units" role="group" aria-label={`${label} units`}>{units.map(item =>
      <button key={item} type="button" aria-pressed={unit === item} onClick={() => { setUnit(item); sync(raw, item) }}>{unitLabels[item] ?? item}</button>)}</span>}
    {value?.kind === 'range' && !raw && <small>Saved range: {value.lower}–{value.upper} {unitLabels[value.unit] ?? value.unit}</small>}
  </div>
}
/** Related entries of one test under a short heading. */
export function FieldSection({ title, note, children }: { title: string; note?: ReactNode; children: ReactNode }) {
  return <section className="audit-test-section" aria-label={title}><h3>{title}</h3><div>{children}</div>{note && <p>{note}</p>}</section>
}
function ReadingInput<U extends string>({ id, raw, unit, sync, min, max, required }: {
  id: string; raw: string; unit: U; sync: (value: string, unit: U) => void; min?: number | undefined;
  max?: number | undefined; required?: boolean | undefined
}) {
  return <input id={id} type="number" step="any"
    inputMode="decimal" min={min} max={max} required={required} value={raw}
    onChange={event => {
      if (!event.currentTarget.validity.badInput) sync(event.currentTarget.value, unit)
    }} />
}
export function TestFields<T extends Test>({ record, change }: {
  record: T; change: <K extends keyof T>(key: K, value: T[K]) => void
}) {
  return <FieldSection title="Test">
    <Choice label="Test status" options={testStatuses} value={record.status} set={value => change('status', value)} />
    <Choice label="Test stage" options={testStages} value={record.stage} set={value => change('stage', value)} />
    <Text label="Test date" type="date" field={record.date} set={value => change('date', value)} />
    <Text label="Test method or standard" field={record.method} set={value => change('method', value)} />
    {(record.status === 'deferred' || record.status === 'unable') &&
      <Text label="Reason testing was stopped or not completed" field={record.reason} required set={value => change('reason', value)} />}
  </FieldSection>
}
export function TestSummary({ record }: { record: Test }) {
  return <p>{testStatuses.find(([id]) => id === record.status)?.[1]} · {testStages.find(([id]) => id === record.stage)?.[1]}
    {valueOf(record.reason) && <> · {valueOf(record.reason)}</>}</p>
}
export function RecordEditor<T extends { id: string }>({ initial, title, save, remove, close, fields, saveLabel = 'Save', aside }: {
  initial: T; title: string; save: (record: T) => Promise<void>; remove?: () => Promise<void>; close: () => void
  fields: (record: T, set: <K extends keyof T>(key: K, value: T[K]) => void) => ReactNode
  saveLabel?: string; aside?: (run: (action: () => Promise<void>) => void, saving: boolean) => ReactNode
}) {
  const dialog = useEditingDialog()
  const [record, setRecord] = useState(initial)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [confirmDelete, setConfirmDelete] = useState(false)
  const persist = async (action: () => Promise<void>) => {
    setError('')
    setSaving(true)
    try { await action(); close() }
    catch (failure) { setError(failure instanceof Error ? failure.message : 'The changes were not saved.') }
    finally { setSaving(false) }
  }
  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (!saving && !confirmDelete) void persist(() => save(record))
  }
  return <dialog ref={dialog} className="audit-attic-modal audit-design-modal audit-diagnostic-modal" aria-labelledby="diagnostic-editor-title"
    onCancel={event => { event.preventDefault(); if (!saving) close() }}>
    <form onSubmit={submit}>
      <header className="audit-attic-modal-header">
        <ModalHeading id="diagnostic-editor-title" title={title} icon="testing" subtitle="Testing & Safety" />
        <button type="button" className="audit-attic-modal-close" aria-label="Close without saving" disabled={saving} onClick={close}><Icon name="close" /></button>
      </header>
      <div className="audit-attic-modal-body">
        {error && <p className="audit-save-error" role="alert">{error}</p>}
        {confirmDelete ? <p role="alert">Delete this record? This cannot be undone.</p> :
          <fieldset className="audit-attic-modal-grid audit-diagnostic-fields" disabled={saving}>
            {fields(record, (key, value) => setRecord(previous => ({ ...previous, [key]: value })))}
          </fieldset>}
      </div>
      <footer className="audit-attic-modal-footer">
        {!confirmDelete && aside?.(action => void persist(action), saving)}
        {remove && !confirmDelete && <button type="button" className="audit-button audit-button-secondary" disabled={saving}
          onClick={() => setConfirmDelete(true)}>Delete</button>}
        <button type="button" className="audit-button audit-button-secondary" disabled={saving}
          onClick={confirmDelete ? () => setConfirmDelete(false) : close}>{confirmDelete ? 'Keep record' : 'Cancel'}</button>
        {confirmDelete && remove ? <button type="button" className="audit-button" disabled={saving}
          onClick={() => void persist(remove)}>Delete record</button> :
          <button className="audit-button" disabled={saving}>{saving ? 'Saving...' : saveLabel}</button>}
      </footer>
    </form>
  </dialog>
}
