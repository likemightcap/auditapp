import { useRef, type InputHTMLAttributes } from 'react'
import { chooseObservation, enterText, formatPhoneForDisplay, hasObservation, presetCode, type InputCell } from './fieldInput'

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

export function SegmentedChoice({ id, label, value, choices, describedBy, invalid, onChange }: {
  id: string; label: string; value: string
  choices: readonly { code: string; label: string }[]
  describedBy?: string; invalid?: boolean
  onChange: (value: string) => void
}) {
  return <div id={id} className="audit-segmented-choice" role="group" aria-label={label}
    aria-describedby={describedBy} aria-invalid={invalid}>
    {choices.map((choice) => <button key={choice.code} type="button" aria-pressed={value === choice.code}
      data-value={choice.code} title={value === choice.code ? 'Select again to clear' : undefined}
      onClick={() => onChange(value === choice.code ? 'unanswered' : choice.code)}>{choice.label}</button>)}
  </div>
}

export function PresetWithCustomInput({ id, label, cell, presets, unknownChoice = false, contextualStates, customMode, onCustomMode, onChange, inputProps }: {
  id: string; label: string; cell: InputCell; presets: readonly { code: string; label: string }[]
  unknownChoice?: boolean
  contextualStates?: readonly ('not_observed' | 'not_applicable')[]
  customMode: boolean; onCustomMode: (custom: boolean) => void
  onChange: (cell: InputCell, immediate: boolean) => void
  inputProps: InputHTMLAttributes<HTMLInputElement>
}) {
  const input = useRef<HTMLInputElement>(null)
  const code = presetCode(cell, presets)
  const custom = customMode || (cell.state === 'answered' && code === undefined)
  const selected = custom ? 'custom' : cell.state === 'answered' ? `preset:${code}` : cell.state
  return <div className="audit-preset-input">
    <select id={id} aria-label={label} aria-describedby={inputProps['aria-describedby']}
      aria-invalid={inputProps['aria-invalid']} value={selected} onChange={(event) => {
        const value = event.target.value
        if (value === 'custom') {
          onCustomMode(true)
          requestAnimationFrame(() => input.current?.focus())
        } else {
          onCustomMode(false)
          onChange(value.startsWith('preset:') ? enterText(cell, value.slice(7)) : chooseObservation(cell, value), true)
        }
      }}>
      <option value="unanswered">Choose...</option>
      {presets.map(({ code, label }) => <option key={code} value={`preset:${code}`}>{label}</option>)}
      {unknownChoice && <option value="unknown">Unknown</option>}
      {contextualStates?.map(state => <option key={state} value={state}>{state === 'not_observed' ? 'Not observed' : 'Not applicable'}</option>)}
      <option value="custom">Other / Exact</option>
      {hasObservation(cell) && cell.state !== 'unknown' && !contextualStates?.some(state => state === cell.state) &&
        <option value={cell.state}>{cell.state.replaceAll('_', ' ')}</option>}
    </select>
    {custom && <input {...inputProps} ref={input} id={`${id}-exact`} aria-label={`${label}: exact value`} type="text"
      onChange={(event) => { onCustomMode(true); inputProps.onChange?.(event) }} />}
  </div>
}
