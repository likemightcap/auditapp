import { useRef, useState, type InputHTMLAttributes } from 'react'
import { observationStates, type InputCell } from './fieldInput'
import { Icon } from '../Icon'

export function YearInput({ cell, inputProps, customMode, onCustomMode, onChange, onObservation }: {
  cell: InputCell; inputProps: InputHTMLAttributes<HTMLInputElement>; customMode: boolean
  onCustomMode: (custom: boolean) => void; onChange: (year: string) => void
  onObservation: (state: string) => void
}) {
  const [open, setOpen] = useState(false)
  const [century, setCentury] = useState<number | null>(null)
  const [decade, setDecade] = useState<number | null>(null)
  const input = useRef<HTMLInputElement>(null)
  const current = new Date().getFullYear()
  const starts = century === null
    ? Array.from({ length: Math.floor(current / 100) - 9 }, (_, i) => Math.floor(current / 100) * 100 - i * 100)
    : Array.from({ length: 10 }, (_, i) => (decade ?? century) + i * (decade === null ? 10 : 1)).filter(year => year <= current)
  return <div className="audit-year-picker">
    {customMode ? <input {...inputProps} ref={input} type="text" inputMode="numeric" aria-label="Exact year" /> :
      <button id={inputProps.id} type="button" className="audit-year-value" aria-expanded={open}
        aria-invalid={inputProps['aria-invalid']} aria-describedby={inputProps['aria-describedby']}
        onClick={() => setOpen(!open)}><Icon name="recent" />{cell.state === 'answered' ? cell.input : cell.state === 'unanswered' ? 'Choose year' : cell.state.replaceAll('_', ' ')}</button>}
    {open && !customMode && <div className="audit-year-options" role="group" aria-label="Choose construction year">
      <div className="audit-year-breadcrumb">
        <button type="button" onClick={() => { setCentury(null); setDecade(null) }}>Century</button>
        {century !== null && <button type="button" onClick={() => setDecade(null)}>{century}s</button>}
        {decade !== null && <span>{decade}s</span>}
      </div>
      <div className="audit-year-grid">{starts.map(year => <button key={year} type="button" data-year={year}
        aria-pressed={decade !== null && cell.state === 'answered' && cell.input === String(year)}
        onClick={() => {
          if (century === null) setCentury(year)
          else if (decade === null) setDecade(year)
          else { onChange(String(year)); setOpen(false) }
        }}>{decade !== null ? year : `${year}-${Math.min(current, year + (century === null ? 99 : 9))}`}</button>)}</div>
      <div className="audit-year-observations">{observationStates.map(([state, label]) =>
        <button key={state} type="button" data-observation={state} onClick={() => { onObservation(state); setOpen(false) }}>
          {state === 'unanswered' ? 'Clear year' : label}
        </button>)}</div>
    </div>}
    {(open || customMode) && <button type="button" className="audit-year-mode" onClick={() => {
      onCustomMode(!customMode); setOpen(false)
      if (!customMode) requestAnimationFrame(() => input.current?.focus())
    }}>{customMode ? 'Use year picker' : 'Exact year'}</button>}
  </div>
}
