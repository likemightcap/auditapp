import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { answered, valueOf, type Field, type Measurement } from '../../domain/audit/fields'
import type { Option } from '../../domain/options/catalogs'
import { Icon } from '../Icon'
import { ObservationMenu } from './IllustratedChoice'
import { formatMeasurement } from './measurementFormatting'

const manual = () => ({ source: 'manual' as const, recordedAt: new Date().toISOString(), reference: null })
const special = (field: Field<unknown>) => field.state !== 'answered' && field.state !== 'unanswered'
// A removed or replaced entry must not keep blocking its record.
function useReport(onInvalid?: (invalid: boolean) => void) {
  const report = useRef(onInvalid)
  useEffect(() => { report.current = onInvalid })
  useEffect(() => () => report.current?.(false), [])
}
function Shell({ id, label, unit, field, observations, onObserve, path, wide, note, children }: {
  id?: string; label: string; unit?: string; field: Field<unknown>; observations: boolean; path?: string; wide?: boolean; note?: ReactNode
  onObserve: (state: 'unanswered' | 'unknown' | 'not_observed' | 'not_applicable') => void; children: ReactNode
}) {
  return <div className="audit-entry" data-field-id={path} data-wide={wide || undefined}>
    <div className="audit-field-heading">{id ? <label className="audit-info-label" htmlFor={id}>{label}{unit && <span> ({unit})</span>}</label> :
      <span className="audit-info-label">{label}{unit && <span> ({unit})</span>}</span>}
      {observations && <ObservationMenu label={label} state={field.state} onChange={onObserve} />}</div>
    {children}
    {special(field) && <p className="audit-observation-note">Recorded as {field.state.replaceAll('_', ' ')}{'reason' in field && field.reason ? `: ${field.reason}` : ''}.</p>}
    {note && <p className="audit-entry-note">{note}</p>}
  </div>
}

type NumericField = Field<number> | Field<Measurement>
/** A precise number with its unit always visible, plus one-tap common values. */
export function MeasureEntry({ label, value, unit, unitLabel = unit, scalar = false, presets, presetLabel, step, min = 0, max, integer = false,
  path, wide, note, observations = true, placeholder, action, onChange, onInvalid }: {
  label: string; value: NumericField; unit?: string; unitLabel?: string; scalar?: boolean
  presets?: readonly number[]; presetLabel?: (value: number) => string; step?: number; min?: number | null; max?: number; integer?: boolean
  path?: string; wide?: boolean; note?: ReactNode; observations?: boolean; placeholder?: string; action?: ReactNode
  // Callers name the unit, so the field they pass in is the type they get back.
  onChange: (field: never) => void; onInvalid?: (invalid: boolean) => void
}) {
  const id = useId()
  useReport(onInvalid)
  const [raw, setRaw] = useState<string | null>(null)
  const saved = value.state === 'answered' ? value.value : undefined
  const range = typeof saved === 'object' && saved.kind === 'range' ? saved : null
  const current = typeof saved === 'number' ? saved : saved && saved.kind !== 'range' ? saved.value : undefined
  const problem = (text: string) => {
    const number = Number(text)
    if (!text.trim()) return null
    if (!Number.isFinite(number)) return 'Enter a number.'
    if (min !== null && number < min) return min === 0 ? 'Enter a nonnegative number.' : `Enter ${min} or more.`
    if (max !== undefined && number > max) return `Enter a value no greater than ${max.toLocaleString('en-US')}.`
    return integer && !Number.isInteger(number) ? 'Enter a whole number.' : null
  }
  const error = raw === null ? null : problem(raw)
  // Keep what was typed ("5.", "5.50") while it still means the saved number.
  const shown = raw !== null && (error || (raw.trim() ? Number(raw) === current : current === undefined)) ? raw : current === undefined ? '' : String(current)
  const emit = onChange as (field: unknown) => void
  const enter = (text: string) => {
    setRaw(text)
    const bad = problem(text) !== null
    onInvalid?.(bad)
    if (bad) return
    emit(!text.trim() ? { state: 'unanswered' } : answered(scalar ? Number(text) : { kind: 'exact', value: Number(text), unit }, manual()))
  }
  const nudge = (by: number) => enter(String(Math.max(min ?? -Infinity, Math.min(max ?? Infinity, Math.round(((current ?? 0) + by) * 1000) / 1000))))
  return <Shell id={id} label={label} field={value} observations={observations} path={path} wide={wide}
    note={<>{range && `Saved range: ${formatMeasurement(range.lower, 'decimal')}–${formatMeasurement(range.upper, 'decimal')}. Enter an exact value to replace it. `}{note}</> }
    onObserve={state => { setRaw(null); onInvalid?.(false); emit(state === 'unanswered' ? { state } : { state, reason: '' }) }}>
    <span className="audit-entry-measure">
      {step !== undefined && <button type="button" aria-label={`Decrease ${label}`} onClick={() => nudge(-step)}><Icon name="minus" /></button>}
      <span className="audit-control-with-unit"><input id={id} type="text" inputMode={min === null ? 'text' : 'decimal'} autoComplete="off" value={shown} aria-invalid={error !== null}
        placeholder={placeholder} onChange={event => enter(event.target.value)} onBlur={() => { if (!error) setRaw(null) }} />
        {unitLabel && <span aria-hidden="true">{unitLabel}</span>}</span>
      {step !== undefined && <button type="button" aria-label={`Increase ${label}`} onClick={() => nudge(step)}><Icon name="plus" /></button>}
      {action}
    </span>
    {error && <span className="audit-field-error" role="alert">{error}</span>}
    {presets && <span className="audit-entry-presets" role="group" aria-label={`Common ${label.toLowerCase()} values`}>
      {presets.map(item => <button key={item} type="button" aria-pressed={current === item} onClick={() => { setRaw(null); enter(String(item)) }}>
        {presetLabel ? presetLabel(item) : formatMeasurement(item, 'decimal')}</button>)}</span>}
  </Shell>
}

/** Short lists are one tap; longer ones use the tablet's own picker. */
export function ChoiceEntry<T extends string>({ label, value, options, onChange, path, wide, note, observations = true, select }: {
  label: string; value: Field<T>; options: readonly { code: T; label: string }[] | readonly Option<T>[]; onChange: (field: Field<T>) => void
  path?: string; wide?: boolean; note?: ReactNode; observations?: boolean; select?: boolean
}) {
  const id = useId()
  const current = valueOf(value)
  const compact = select === undefined ? options.length <= 5 && options.every(option => option.label.length <= 26) : !select
  const choose = (code: string | undefined) => {
    const option = options.find(item => item.code === code)
    onChange(option ? answered(option.code, manual()) as Field<T> : { state: 'unanswered' })
  }
  return <Shell id={compact ? undefined : id} label={label} field={value} observations={observations} path={path} wide={wide} note={note}
    onObserve={state => onChange(state === 'unanswered' ? { state } : { state, reason: '' })}>
    {compact ? <span className="audit-entry-choices" role="group" aria-label={label}>{options.map(option =>
      <button key={option.code} type="button" aria-pressed={current === option.code} onClick={() => choose(current === option.code ? undefined : option.code)}>{option.label}</button>)}</span> :
      <select id={id} value={current ?? ''} onChange={event => choose(event.target.value)}><option value="">Choose...</option>
        {current !== undefined && !options.some(option => option.code === current) && <option value={current}>{current.replaceAll('_', ' ')} (saved)</option>}
        {options.map(option => <option key={option.code} value={option.code}>{option.label}</option>)}</select>}
  </Shell>
}
export function YesNoEntry({ label, value, onChange, yes = 'Yes', no = 'No', path }: {
  label: string; value: Field<boolean>; onChange: (field: Field<boolean>) => void; yes?: string; no?: string; path?: string
}) {
  const current = valueOf(value)
  return <Shell label={label} field={value} observations path={path} onObserve={state => onChange(state === 'unanswered' ? { state } : { state, reason: '' })}>
    <span className="audit-entry-choices" role="group" aria-label={label}>{([[true, yes], [false, no]] as const).map(([code, text]) =>
      <button key={text} type="button" aria-pressed={current === code} onClick={() => onChange(current === code ? { state: 'unanswered' } : answered(code, manual()))}>{text}</button>)}</span>
  </Shell>
}
export function TextEntry({ label, value, onChange, multiline = false, wide, path, placeholder }: {
  label: string; value: Field<string>; onChange: (field: Field<string>) => void; multiline?: boolean; wide?: boolean; path?: string; placeholder?: string
}) {
  const id = useId()
  const props = { id, value: valueOf(value) ?? '', placeholder,
    onChange: (event: { target: { value: string } }) => onChange(event.target.value ? answered(event.target.value, manual()) : { state: 'unanswered' }) }
  return <Shell id={id} label={label} field={value} observations={false} path={path} wide={wide ?? multiline} onObserve={() => {}}>
    {multiline ? <textarea rows={2} {...props} /> : <input type="text" autoComplete="off" {...props} />}</Shell>
}
