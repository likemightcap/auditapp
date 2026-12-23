import type { FieldPresentation } from '../../domain/audit/fieldOwnership'
import { useState } from 'react'
import { chooseObservation, convertPitchUnit, enterDate, enterText, formatNumericInput, formatPhoneForDisplay, hasObservation, observationStates, type InputCell } from './fieldInput'
import type { MeasurementFormat } from './measurementFormatting'
import { CounterInput, PresetWithCustomInput, SegmentedChoice, TelephoneInput } from './InputControls'
import { YearInput } from './YearInput'
import { CheckGlyph } from '../DesignSystem'
import { Icon } from '../Icon'
import { useFieldRequirement } from '../review/ReviewContext'
import type { RequirementState } from '../progress'
import './field-controls.css'

export interface AuditFieldDefinition {
  id: string
  label: string
  kind: 'text' | 'email' | 'tel' | 'date' | 'number' | 'boolean' | 'option' | 'chips' | 'notes'
  options?: readonly { code: string; label: string }[]
  observationOptions?: boolean
  unknownChoice?: boolean
  numericMode?: 'numeric' | 'decimal'
  presets?: readonly { code: string; label: string }[]
  unit?: string
  /** Shows - / + buttons around exact entry. */
  counterStep?: number
  units?: readonly { code: string; label: string }[]
  contextualStates?: readonly ('not_observed' | 'not_applicable')[]
  buttonFirst?: boolean
  compass?: boolean
  yearPicker?: boolean
  customLabel?: string
  clearSelected?: boolean
  measurementFormat?: MeasurementFormat
  observationActions?: boolean
  requirement?: RequirementState
}
export function AuditFieldInput({ field, cell, access, error, onChange, onFocus, onBlur, customMode = false, onCustomMode }: {
  field: AuditFieldDefinition
  cell: InputCell
  access: FieldPresentation
  error?: string
  onChange: (cell: InputCell, immediate: boolean) => void
  onFocus: () => void
  onBlur: () => void
  customMode?: boolean
  onCustomMode?: (custom: boolean) => void
}) {
  const [focused, setFocused] = useState(false)
  const requirement = useFieldRequirement(field.id) ?? field.requirement
  const id = `job-field-${encodeURIComponent(field.id)}`
  const observation = hasObservation(cell)
  const input = typeof cell.input === 'string' ? cell.input : ''
  const displayedInput = field.measurementFormat && !focused && !error ? formatNumericInput(input, field.measurementFormat) : input
  const stateLabel = observationStates.find(([state]) => state === cell.state)?.[1] ?? ''
  const choices = field.kind === 'boolean' ? [{ code: 'true', label: 'Yes' }, { code: 'false', label: 'No' }] : field.options
  const segmented = field.kind === 'boolean' || field.kind === 'option' && choices !== undefined &&
    (field.buttonFirst ? choices.length <= 8 : choices.length + (field.unknownChoice ? 1 : 0) <= 4)
  const allowUnknownToggle = access.editable && field.unknownChoice && !field.contextualStates?.length && !segmented && field.kind !== 'chips' &&
    field.kind !== 'option' && !field.counterStep && !(field.kind === 'number' && field.presets)
  // Presets that already name their unit do not repeat it underneath.
  const labelled = Boolean(field.presets?.length && field.presets.every(item => /[a-z]/i.test(item.label)))
  const descriptionId = [error && `${id}-error`, access.caption && `${id}-source`, observation && `${id}-observation`,
    field.unit && !(field.presets && (field.unit === 'ft' || labelled)) && `${id}-unit`, requirement && `${id}-requirement`].filter(Boolean).join(' ') || undefined
  const displayValue = observation ? `${stateLabel}${cell.reason ? `: ${cell.reason}` : ''}` :
    cell.state === 'unanswered' ? 'Not entered' : field.kind === 'chips'
      ? (Array.isArray(cell.input) ? cell.input.map((code) => choices?.find((choice) => choice.code === code)?.label ?? code).join(', ') : '') || 'No concerns'
      : field.kind === 'tel' ? formatPhoneForDisplay(input) : choices?.find(({ code }) => code === input)?.label ?? displayedInput
  const textProps = {
    id, value: observation ? '' : displayedInput,
    placeholder: observation ? stateLabel : 'Not entered',
    inputMode: field.kind === 'number' ? field.numericMode ?? 'decimal' : undefined,
    'aria-invalid': Boolean(error), 'aria-describedby': descriptionId,
    onFocus: () => { setFocused(true); onFocus() },
    onBlur: () => { setFocused(false); onBlur() },
    onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => onChange(enterText(cell, event.target.value), false),
  }
  const secondaryStates = field.observationActions && access.editable && (field.kind !== 'option' || segmented)
  const presetUnit = field.unit === 'ft' && !labelled ? ' ft' : ''
  const presets = presetUnit ? field.presets?.map(item => ({ ...item, label: `${item.label}${presetUnit}` })) : field.presets
  const inlineUnit = field.unit && field.kind === 'number' && !field.presets && !field.units && access.editable && !field.yearPicker
  const requirementCheck = requirement === 'required_satisfied' ? <CheckGlyph /> : null
  const fieldLabel = (field.kind === 'chips' || segmented) && access.editable ? <span className="audit-info-label" data-requirement={requirement}>{field.label}{requirementCheck}</span> : <label htmlFor={id} data-requirement={requirement}>{field.label}{requirementCheck}</label>
  return <div className={`audit-info-field${field.kind === 'chips' || field.kind === 'notes' ? ' audit-info-field-wide' : ''}`}
    data-field-id={field.id} data-read-only={!access.editable} data-button-first={field.buttonFirst}>
    {secondaryStates ? <div className="audit-field-heading">{fieldLabel}
      <details className="audit-observation-menu"><summary aria-label={`${field.label}: more options`}><Icon name="more" /></summary>
        <div role="group" aria-label={`${field.label}: observation options`}>
          {observationStates.map(([state, name]) => <button key={state} type="button" data-observation={state}
            aria-pressed={cell.state === state} onClick={event => {
              onChange(chooseObservation(cell, state), true)
              event.currentTarget.closest('details')?.removeAttribute('open')
            }}>{state === 'unanswered' ? 'Clear observation' : name}</button>)}
        </div>
      </details>
    </div> : fieldLabel}
    {requirement && <span id={`${id}-requirement`} className="audit-sr-only">{requirement === 'required_satisfied' ? 'Required, satisfied' : requirement === 'required_unanswered' ? 'Required, unanswered' : requirement === 'optional' ? 'Optional' : ''}</span>}
    {access.caption && <span id={`${id}-source`} className="audit-sr-only">{access.caption}</span>}
    {!access.editable ? <textarea id={id} className="audit-managed-value" readOnly rows={field.kind === 'notes' || field.kind === 'chips' ? 3 : 1}
      value={displayValue} title={access.caption ?? 'Read-only'} aria-describedby={descriptionId} /> :
      segmented ? <SegmentedChoice id={id} label={field.label} describedBy={descriptionId} invalid={Boolean(error)} compass={field.compass} clearSelected={field.clearSelected}
        value={cell.state === 'answered' ? `value:${input}` : cell.state}
        choices={[...(choices ?? []).map((choice) => ({ ...choice, code: `value:${choice.code}` })),
          ...(field.unknownChoice && !field.observationActions ? [{ code: 'unknown', label: 'Unknown' }] : [])]}
        onChange={(value) => onChange(value.startsWith('value:') ? { state: 'answered', input: value.slice(6), reason: '' } : chooseObservation(cell, value), true)} /> :
      field.kind === 'option' ? <select id={id}
        aria-invalid={Boolean(error)} aria-describedby={descriptionId}
        value={cell.state === 'answered' ? `value:${input}` : cell.state} onChange={(event) => {
          const value = event.target.value
          onChange(value.startsWith('value:') ? { state: 'answered', input: value.slice(6), reason: '' } : chooseObservation(cell, value), true)
        }}>
        <option value="unanswered">Choose...</option>
        {choices?.map(({ code, label }) => <option key={code} value={`value:${code}`}>{label}</option>)}
        {(field.unknownChoice || cell.state === 'unknown') && <option value="unknown">Unknown</option>}
        {field.contextualStates?.map(state => <option key={state} value={state}>{observationStates.find(([code]) => code === state)?.[1]}</option>)}
        {observation && cell.state !== 'unknown' && !field.contextualStates?.some(state => state === cell.state) && <option value={cell.state}>{stateLabel}</option>}
      </select> : field.kind === 'chips' ? <>
        <div id={id} className="audit-concern-chips" role="group" aria-label={field.label}>
          {field.options?.map(({ code, label }) => {
            const selected = cell.state === 'answered' && Array.isArray(cell.input) ? cell.input : []
            return <button key={code} type="button" aria-pressed={selected.includes(code)}
              onClick={() => onChange({ state: 'answered', input: selected.includes(code) ? selected.filter((value) => value !== code) : [...selected, code], reason: '' }, true)}>{label}</button>
          })}
          <button type="button" aria-pressed={cell.state === 'answered' && Array.isArray(cell.input) && cell.input.length === 0}
            onClick={() => onChange({ state: 'answered', input: [], reason: '' }, true)}>No concerns</button>
          {field.unknownChoice && <button type="button" aria-pressed={cell.state === 'unknown'}
            onClick={() => onChange(cell.state === 'unknown' ? chooseObservation(cell, 'unanswered') : chooseObservation(cell, 'unknown'), true)}>
            Unknown
          </button>}
        </div>
      </> : field.yearPicker ? <YearInput cell={cell} inputProps={textProps}
        customMode={customMode} onCustomMode={custom => onCustomMode?.(custom)}
        onObservation={state => onChange(chooseObservation(cell, state), true)}
        onChange={value => onChange(enterText(cell, value), true)} /> :
      field.kind === 'number' && field.counterStep ? <CounterInput label={field.label} cell={cell} step={field.counterStep}
        inputProps={{ ...textProps, placeholder: observation ? stateLabel : '–' }} onChange={onChange} /> :
      field.kind === 'number' && presets ? <PresetWithCustomInput
        id={id} label={field.label} cell={cell} presets={presets} inputProps={textProps}
        buttonFirst={field.buttonFirst} customLabel={field.customLabel} clearSelected={field.clearSelected}
        unknownChoice={field.unknownChoice && !field.buttonFirst}
        contextualStates={field.contextualStates}
        customMode={customMode} onCustomMode={(custom) => {
          if (!onCustomMode) throw new Error('Preset fields require a custom-entry state handler.')
          onCustomMode(custom)
        }} onChange={onChange} /> :
      field.kind === 'notes' ? <textarea {...textProps} rows={4} /> :
      field.kind === 'tel' ? <TelephoneInput {...textProps} /> :
      field.kind === 'date' ? <input {...textProps} type="date" min="0001-01-01" max="9999-12-31"
        value={/^\d{4}-\d{2}-\d{2}$/.test(input) && !observation ? input : ''}
        onChange={(event) => onChange(enterDate(cell, event.target.value, event.target.validity.badInput), false)} /> :
      inlineUnit ? <div className="audit-control-with-unit"><input {...textProps} type="text" />
        <span id={`${id}-unit`}>{field.unit}</span></div> :
      <input {...textProps} type={field.kind === 'email' ? 'email' : 'text'}
        autoComplete={field.kind === 'email' ? 'email' : undefined} inputMode={field.kind === 'email' ? 'email' : textProps.inputMode} />}
    {allowUnknownToggle && !field.buttonFirst && <div className="audit-field-quick-state">
      <button type="button" aria-pressed={cell.state === 'unknown'}
        onClick={() => onChange(cell.state === 'unknown' ? chooseObservation(cell, 'unanswered') : chooseObservation(cell, 'unknown'), true)}>
        Unknown
      </button>
    </div>}
    {field.unit && !inlineUnit && !(field.presets && (field.unit === 'ft' || labelled)) && <span id={`${id}-unit`} className="audit-input-unit">{field.unit}</span>}
    {field.units && <label className="audit-measurement-unit">Units
      <select aria-label={`${field.label}: units`} disabled={!access.editable} value={cell.unit ?? field.units[0]?.code}
        onChange={event => onChange(convertPitchUnit(cell, event.target.value), true)}>
        {field.units.map(unit => <option key={unit.code} value={unit.code}>{unit.label}</option>)}
      </select>
    </label>}
    {cell.measurementKind && cell.measurementKind !== 'exact' && <p className="audit-info-hint">
      Saved {cell.measurementKind}. Entering a number replaces it with an exact value.
    </p>}
    {observation && <p className="audit-observation-note" id={`${id}-observation`}>
      {stateLabel}{cell.reason ? `: ${cell.reason}` : ''}{access.editable ? '. Retained until you enter a value or change this observation.' : ''}
    </p>}
    {access.editable && !field.unknownChoice && (field.observationOptions || observation) && <details className="audit-observation-options">
      <summary>{observation ? 'Observation details' : 'Observation options'}</summary>
      <label htmlFor={`${id}-state`} className="audit-sr-only">{field.label}: observation</label>
      <select id={`${id}-state`} value={cell.state === 'answered' ? 'keep' : cell.state}
        onChange={(event) => onChange(chooseObservation(cell, event.target.value), true)}>
        {cell.state === 'answered' && <option value="keep" disabled>Keep entered value</option>}
        {observationStates.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </select>
      {observation && <input aria-label={`${field.label}: reason (optional)`} placeholder="Reason (optional)"
        value={cell.reason} onFocus={onFocus} onBlur={onBlur}
        onChange={(event) => onChange({ ...cell, reason: event.target.value }, false)} />}
    </details>}
    {error && <p className="audit-field-error" id={`${id}-error`}>{error}</p>}
  </div>
}
