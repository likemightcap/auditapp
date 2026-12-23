import { useRef, type InputHTMLAttributes } from 'react'
import { Icon } from '../Icon'
import { chooseObservation, enterText, formatPhoneForDisplay, hasObservation, isNumericInput, presetCode, type InputCell } from './fieldInput'

export function TelephoneInput(props: InputHTMLAttributes<HTMLInputElement> & { value: string }) {
  const formatted = formatPhoneForDisplay(props.value)
  const preview = formatted !== props.value
  const previewId = preview && props.id ? `${props.id}-formatted` : undefined
  return <>
    <input {...props} type="tel" inputMode="tel" autoComplete="tel"
      aria-describedby={[props['aria-describedby'], previewId].filter(Boolean).join(' ') || undefined} />
    {preview && <span id={previewId} className="audit-input-preview">{formatted}</span>}
  </>
}

export function SegmentedChoice({ id, label, value, choices, describedBy, invalid, onChange, compass, clearSelected = true }: {
  id: string; label: string; value: string
  choices: readonly { code: string; label: string }[]
  describedBy?: string; invalid?: boolean
  compass?: boolean
  clearSelected?: boolean
  onChange: (value: string) => void
}) {
  return <div id={id} className={`audit-segmented-choice${compass ? ' audit-compass-choice' : ''}`} role="group" aria-label={label}
    aria-describedby={describedBy} aria-invalid={invalid}>
    {choices.map((choice) => <button key={choice.code} type="button" aria-pressed={value === choice.code}
      data-value={choice.code} title={value === choice.code && clearSelected ? 'Select again to clear' : undefined}
      onClick={() => onChange(value === choice.code && clearSelected ? 'unanswered' : choice.code)}>{choice.label}</button>)}
  </div>
}

// Text entry stays available for exact values; the buttons only move by the field's natural step.
export function CounterInput({ label, cell, step, min = 0, inputProps, unit, onChange }: {
  label: string; cell: InputCell; step: number; min?: number; unit?: string
  inputProps: InputHTMLAttributes<HTMLInputElement>
  onChange: (cell: InputCell, immediate: boolean) => void
}) {
  const raw = typeof cell.input === 'string' ? cell.input.trim() : ''
  const current = cell.state === 'answered' && isNumericInput(raw) ? Number(raw) : null
  const move = (direction: 1 | -1) => {
    const next = current === null ? Math.max(min, direction > 0 ? Math.max(1, step) : min) :
      Math.max(min, Math.round((current + direction * step) * 1000) / 1000)
    onChange(enterText(cell, String(next)), true)
  }
  return <div className="audit-counter" role="group" aria-label={label}>
    <button type="button" aria-label={`Decrease ${label.toLowerCase()}`} disabled={current === null || current <= min}
      onClick={() => move(-1)}><Icon name="minus" /></button>
    <span className="audit-counter-value"><input {...inputProps} type="text" autoComplete="off" />{unit && <span>{unit}</span>}</span>
    <button type="button" aria-label={`Increase ${label.toLowerCase()}`} onClick={() => move(1)}><Icon name="plus" /></button>
  </div>
}

export function PresetWithCustomInput({ id, label, cell, presets, unknownChoice = false, contextualStates, customMode, onCustomMode, onChange, inputProps, buttonFirst, customLabel = 'Other / Exact', clearSelected }: {
  id: string; label: string; cell: InputCell; presets: readonly { code: string; label: string }[]
  unknownChoice?: boolean
  contextualStates?: readonly ('not_observed' | 'not_applicable')[]
  customMode: boolean; onCustomMode: (custom: boolean) => void
  onChange: (cell: InputCell, immediate: boolean) => void
  inputProps: InputHTMLAttributes<HTMLInputElement>
  buttonFirst?: boolean
  customLabel?: string
  clearSelected?: boolean
}) {
  const input = useRef<HTMLInputElement>(null)
  const code = presetCode(cell, presets)
  const custom = customMode || (cell.state === 'answered' && code === undefined)
  const selected = custom ? 'custom' : cell.state === 'answered' ? `preset:${code}` : cell.state
  const select = (value: string) => {
    if (value === 'custom') {
      onCustomMode(true)
      requestAnimationFrame(() => input.current?.focus())
    } else {
      onCustomMode(false)
      onChange(value.startsWith('preset:') ? enterText(cell, value.slice(7)) : chooseObservation(cell, value), true)
    }
  }
  return <div className="audit-preset-input">
    {buttonFirst ? <SegmentedChoice id={id} label={label} value={selected} describedBy={inputProps['aria-describedby']} clearSelected={clearSelected}
      invalid={Boolean(inputProps['aria-invalid'])} choices={[...presets.map(item => ({ ...item, code: `preset:${item.code}` })),
        { code: 'custom', label: customLabel }]} onChange={select} /> :
      <select id={id} aria-label={label} aria-describedby={inputProps['aria-describedby']}
      aria-invalid={inputProps['aria-invalid']} value={selected} onChange={event => select(event.target.value)}>
      <option value="unanswered">Choose...</option>
      {presets.map(({ code, label }) => <option key={code} value={`preset:${code}`}>{label}</option>)}
      {unknownChoice && <option value="unknown">Unknown</option>}
      {contextualStates?.map(state => <option key={state} value={state}>{state === 'not_observed' ? 'Not observed' : 'Not applicable'}</option>)}
      <option value="custom">Other / Exact</option>
      {hasObservation(cell) && cell.state !== 'unknown' && !contextualStates?.some(state => state === cell.state) &&
        <option value={cell.state}>{cell.state.replaceAll('_', ' ')}</option>}
    </select>}
    {custom && <input {...inputProps} ref={input} id={`${id}-exact`} aria-label={`${label}: exact value`} type="text"
      onChange={(event) => { onCustomMode(true); inputProps.onChange?.(event) }} />}
  </div>
}
