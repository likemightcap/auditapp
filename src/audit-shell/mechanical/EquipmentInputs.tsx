import { useEffect, useId, useRef, useState } from 'react'
import { answered, valueOf, type Field } from '../../domain/audit/fields'
import { chooseObservation } from '../fields/fieldInput'
import { IllustratedChoice, ObservationMenu } from '../fields/IllustratedChoice'
import { YearInput } from '../fields/YearInput'

export function useClearHiddenError(onInvalid: (invalid: boolean) => void) {
  const report = useRef(onInvalid)
  useEffect(() => { report.current = onInvalid }, [onInvalid])
  useEffect(() => () => report.current(false), [])
}
export function InstallationYear({ value, change, invalid }: {
  value: Field<number>; change: (value: Field<number>) => void; invalid: (bad: boolean) => void
}) {
  useClearHiddenError(invalid)
  const id = useId()
  const [custom, setCustom] = useState(false)
  const [raw, setRaw] = useState<string | null>(null)
  const text = raw ?? String(valueOf(value) ?? '')
  const bad = raw !== null && raw.trim() !== '' && (!/^\d+$/.test(raw) || Number(raw) > new Date().getFullYear())
  const enter = (next: string) => {
    setRaw(next)
    const valid = /^\d+$/.test(next) && Number(next) <= new Date().getFullYear()
    invalid(next.trim() !== '' && !valid)
    if (valid) change(answered(Number(next)))
    else if (!next.trim()) change({ state: 'unanswered' })
  }
  const cell = { state: value.state, input: text, reason: 'reason' in value ? value.reason : '' }
  return <div className="audit-attic-association">
    <label htmlFor={id}>Installation Year</label>
    <YearInput cell={cell} customMode={custom} onCustomMode={next => {
      setCustom(next); setRaw(null); invalid(false)
    }} inputProps={{ id, value: text, 'aria-invalid': bad, onChange: e => enter(e.target.value) }}
      onChange={enter} onObservation={state => {
        const observation = chooseObservation(cell, state)
        if (observation.state !== 'answered') change(observation.state === 'unanswered'
          ? { state: 'unanswered' } : { state: observation.state, reason: observation.reason })
        setRaw(null); invalid(false)
      }} />
    {bad && <small role="alert">Enter a whole year no later than {new Date().getFullYear()}.</small>}
  </div>
}
// Every type stays one tap away; once chosen, the picture collapses so the form starts near the top.
export function TypePicture<T extends string>({ label, value, options, image, onChange }: {
  label: string; value: Field<T>; options: readonly { code: T; label: string }[]
  image: (code: string | undefined) => string | null; onChange: (field: Field<T>) => void
}) {
  const selected = options.find(item => item.code === valueOf(value))
  const [open, setOpen] = useState(!selected)
  return <div className="audit-mechanical-wide audit-type-picture">
    <div className="audit-field-heading"><span className="audit-info-label">{label}</span>
      <ObservationMenu label={label} state={value.state} onChange={state => { onChange(state === 'unanswered' ? { state } : { state, reason: '' }); setOpen(true) }} /></div>
    {open || !selected ? <IllustratedChoice label={label} size="equipment" value={selected?.code} onChange={code => { onChange(answered(code)); setOpen(false) }}
      options={options.map(item => ({ ...item, image: image(item.code) }))} /> :
      <div className="audit-type-selected">{image(selected.code) && <img src={image(selected.code)!} alt="" />}<strong>{selected.label}</strong>
        <button type="button" className="audit-button audit-button-secondary" onClick={() => setOpen(true)}>Change type</button></div>}
    {value.state !== 'answered' && value.state !== 'unanswered' && <p className="audit-observation-note">Recorded as {value.state.replaceAll('_', ' ')}.</p>}
  </div>
}
