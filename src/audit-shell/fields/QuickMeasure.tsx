import { useState } from 'react'
import { valueOf, type Field, type Measurement } from '../../domain/audit/fields'
import { CounterInput } from './InputControls'
import { isNumericInput, type InputCell } from './fieldInput'

/** Commits on every step and after typing; text that is not a usable number stays visible with its error. */
export function QuickMeasure({ label, suffix, value, step, max, disabled, onCommit }: {
  label: string; suffix: string; value: Field<Measurement>; step?: number; max?: number; disabled?: boolean
  onCommit: (value: number | null) => void
}) {
  const [raw, setRaw] = useState<string | null>(null)
  const saved = valueOf(value)
  const usable = (text: string) => isNumericInput(text) && Number(text) >= 0 && (max === undefined || Number(text) <= max)
  const invalid = raw !== null && raw.trim() !== '' && !usable(raw)
  const range = saved?.kind === 'range'
  const text = raw ?? (saved && saved.kind !== 'range' ? String(saved.value) : '')
  const cell: InputCell = { state: text.trim() ? 'answered' : 'unanswered', input: text, reason: '' }
  const commit = (input: string) => {
    if (input.trim() && !usable(input)) return
    if (!(saved === undefined && value.state === 'unanswered' && !input.trim())) onCommit(input.trim() ? Number(input) : null)
    setRaw(null)
  }
  const props = { 'aria-label': label, inputMode: 'decimal' as const, value: text, 'aria-invalid': invalid, disabled,
    placeholder: range ? `${saved.lower}–${saved.upper}` : value.state === 'unanswered' ? '–' : value.state.replaceAll('_', ' '),
    onChange: (event: React.ChangeEvent<HTMLInputElement>) => setRaw(event.target.value),
    onBlur: () => { if (raw !== null && !(range && !raw.trim())) commit(raw) },
    onKeyDown: (event: React.KeyboardEvent<HTMLInputElement>) => { if (event.key === 'Enter') event.currentTarget.blur() } }
  return <div className="audit-quick-measure"><span className="audit-info-label" aria-hidden="true">{label}</span>
    {step ? <CounterInput label={label} cell={cell} step={step} unit={suffix} inputProps={props}
      onChange={next => { setRaw(null); commit(String(next.input)) }} /> :
      <span className="audit-control-with-unit"><input type="text" {...props} /><span>{suffix}</span></span>}
    {invalid && <span className="audit-field-error" role="alert">{max === undefined ? 'Enter a nonnegative number.' : `Enter a number from 0 to ${max}.`}</span>}
  </div>
}
