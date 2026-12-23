import { useState } from 'react'
import { answered, valueOf, type Field, type Measurement } from '../../domain/audit/fields'
import { blowerTestSchema, type AuditJob } from '../../domain/audit/model'
import type { AtticSession, AtticSnapshot } from '../envelope/AtticSession'
import { formatMeasurement } from '../fields/measurementFormatting'
import { SegmentedChoice } from '../fields/InputControls'
import { Icon } from '../Icon'
import { illustration } from '../illustrations'
import { Keypad } from './Keypad'
import { applyKey, type KeypadKey } from './keypadInput'
import { blowerResult } from './blowerMath'
import { testStages, testStatuses } from './diagnosticOptions'

type Test = AuditJob['testing']['blowerTests'][number]
type Target = 'airflow' | 'pressure'
const provenance = (source: 'measured' | 'map_geometry', reference: string | null = null) => ({ source, recordedAt: new Date().toISOString(), reference })
const readingText = (field: Field<Measurement> | undefined) => {
  const value = field && valueOf(field)
  return value && value.kind !== 'range' ? String(value.value) : ''
}
const grouped = (text: string) => /^-?\d{4,}(\.\d*)?$/.test(text) ? text.replace(/^(-?)(\d+)/, (_, sign, digits) => sign + Number(digits).toLocaleString('en-US')) : text

/** The two readings taken at the door, kept in the audit's own autosaved draft. Everything else stays in Details. */
export function BlowerBoard({ job, session, map }: { job: AuditJob; session: AtticSession; map: AtticSnapshot['map'] }) {
  const tests = job.testing.blowerTests
  const [chosen, choose] = useState<string | null>(null)
  const [target, setTarget] = useState<Target>('airflow')
  const [raw, setRaw] = useState<{ id: string; target: Target; text: string } | null>(null)
  const [status, setStatus] = useState('')
  const test: Test | undefined = tests.find(item => item.id === chosen) ?? tests[tests.length - 1]
  const id = test?.id ?? 'new'
  const text = (key: Target) => raw && raw.id === id && raw.target === key ? raw.text : readingText(test?.[key])
  const invalid = (key: Target) => { const value = text(key); return value !== '' && !Number.isFinite(Number(value)) }

  const edit = (mutate: (record: Test) => void) => {
    setStatus('')
    let target = test?.id
    session.edit(draft => {
      let record = draft.testing.blowerTests.find(item => item.id === target)
      if (!record) {
        // The auditor is entering a result, so the test they are recording was performed.
        record = { ...blowerTestSchema.create(), status: 'performed' }
        draft.testing.blowerTests.push(record)
        target = record.id
      }
      mutate(record)
    })
    if (target) choose(target)
    return target ?? 'new'
  }
  const enter = (key: Target, next: string) => {
    const number = Number(next)
    const complete = next !== '' && next !== '-' && Number.isFinite(number) && (key === 'pressure' || number >= 0)
    const record = next === '' || complete ? edit(item => {
      if (key === 'airflow') item.airflow = next === '' ? { state: 'unanswered' } : answered({ kind: 'exact', value: number, unit: 'cfm' }, provenance('measured'))
      else item.pressure = next === '' ? { state: 'unanswered' } : answered({ kind: 'exact', value: number, unit: 'pa' }, provenance('measured'))
    }) : id
    setRaw({ id: record, target: key, text: next })
  }
  const step = (key: Target, change: number) => {
    const current = Number(text(key)) || 0
    enter(key, String(Math.round((key === 'airflow' ? Math.max(0, current + change) : current + change) * 1000) / 1000))
  }
  const performed = !test || test.status === 'performed' || test.status === 'unable'
  const result = test ? blowerResult(test) : null
  const pressure = test && valueOf(test.pressure)
  const atFifty = !pressure || pressure.kind === 'exact' && Math.abs(pressure.value) === 50
  const volume = test && valueOf(test.volume)
  const mapped = map?.conditionedVolume.status === 'valid' && map.conditionedVolume.value > 0 ? map.conditionedVolume.value : null
  const mappedArea = map?.conditionedArea.status === 'valid' && map.conditionedArea.value > 0 ? map.conditionedArea.value : null
  const fromLayout = volume?.kind === 'exact' && mapped !== null && Math.abs(volume.value - mapped) < 0.01
  const reading = (key: Target, label: string, unit: string, change: number) => <div className="audit-reading" data-active={target === key}>
    <label htmlFor={`blower-${key}`}>{label}</label>
    <div><input id={`blower-${key}`} type="text" inputMode="decimal" autoComplete="off" aria-invalid={invalid(key)}
      value={target === key && raw?.id === id && raw.target === key ? raw.text : grouped(text(key))} placeholder="–"
      onFocus={() => { setTarget(key); setRaw({ id, target: key, text: text(key) }) }} onBlur={() => { if (!invalid(key) && text(key) !== '-') setRaw(null) }}
      onChange={event => enter(key, event.target.value.replaceAll(',', '').replace('−', '-').trim())} />
      <span>{unit}</span>
      <span className="audit-reading-steps"><button type="button" aria-label={`Increase ${label}`} onClick={() => { setTarget(key); step(key, change) }}><Icon name="chevron-up" /></button>
        <button type="button" aria-label={`Decrease ${label}`} onClick={() => { setTarget(key); step(key, -change) }}><Icon name="chevron-down" /></button></span>
    </div>
    {invalid(key) && <small role="alert">Enter a number.</small>}
  </div>
  const airflowLabel = atFifty ? 'CFM50' : `Airflow at ${formatMeasurement(pressure!.kind === 'exact' ? pressure!.value : 0, 'decimal')} Pa`
  return <section className="audit-blower" aria-label="Current blower door test">
    <div className="audit-blower-tests" role="group" aria-label="Blower door tests">
      {(tests.length ? tests : [undefined]).map((item, index) => <button key={item?.id ?? 'new'} type="button" aria-pressed={item?.id === test?.id}
        onClick={() => { if (item) { choose(item.id); setRaw(null) } }}>Test {String(index + 1).padStart(2, '0')}</button>)}
      {test && <button type="button" className="audit-blower-details" onClick={() =>
        document.querySelector<HTMLButtonElement>(`button[data-review-record="${CSS.escape(`/testing/blowerTests/${encodeURIComponent(test.id)}`)}"]`)?.click()}>
        <Icon name="edit" />All test details</button>}
    </div>
    <div className="audit-blower-grid">
      <img src={illustration('test-blower')} alt="Illustration of a blower door set up in an exterior doorway" />
      <div className="audit-blower-readings">
        <SegmentedChoice id="blower-stage" label="Test stage" clearSelected={false} value={test?.stage ?? 'initial'}
          choices={testStages.map(([code]) => ({ code, label: code === 'initial' ? 'Pre' : code === 'post_work' ? 'Post' : 'Extra' }))}
          onChange={value => { const stage = testStages.find(([code]) => code === value)?.[0]; if (stage) edit(item => { item.stage = stage }) }} />
        {performed ? <>
          {reading('airflow', airflowLabel, 'CFM', 10)}
          {reading('pressure', 'Test pressure', 'Pa', 1)}
        </> : <p className="audit-blower-status">{testStatuses.find(([code]) => code === test?.status)?.[1]}{test && valueOf(test.reason) ? `: ${valueOf(test.reason)}` : ''}.
          Open all test details to change this.</p>}
        <div className="audit-ach"><span>ACH50</span>
          <div><strong>{result?.ach50 != null ? result.ach50.toFixed(2) : '–'}</strong>
            {result?.source === 'estimated' && <small>From an estimated CFM50 of {formatMeasurement(result.cfm50, 'area')}</small>}
            {volume?.kind === 'exact' ? <p>{fromLayout && <Icon name="layout" />}{fromLayout ? 'From Home Layout' : 'Entered volume'} <b>{volume.value.toLocaleString('en-US', { maximumFractionDigits: 1 })} ft³</b></p> :
              mapped !== null && test ? <button type="button" className="audit-attic-link" onClick={() => edit(item => {
                item.volume = answered({ kind: 'exact', value: mapped, unit: 'cu_ft' }, provenance('map_geometry', JSON.stringify(map!.source)))
                if (mappedArea !== null) item.area = answered({ kind: 'exact', value: mappedArea, unit: 'sq_ft' }, provenance('map_geometry', JSON.stringify(map!.source)))
              })}>Use Home Layout volume ({mapped.toLocaleString('en-US', { maximumFractionDigits: 1 })} ft³)</button> :
                <p>{test ? 'Enter the enclosure volume in test details.' : 'Enter a reading to start the test.'}</p>}
            {result === null && test && pressure && !atFifty && <p>ACH50 needs a reading at 50 Pa or a documented CFM50.</p>}
          </div></div>
      </div>
      <div className="audit-blower-pad"><Keypad label={target === 'airflow' ? airflowLabel : 'test pressure'} onKey={(key: KeypadKey) => { if (performed) enter(target, applyKey(text(target), key)) }} />
        {target === 'pressure' && performed && <button type="button" className="audit-button audit-button-secondary" onClick={() => {
          const value = text('pressure'); enter('pressure', value.startsWith('-') ? value.slice(1) : `-${value}`)
        }}>Change sign (±)</button>}
        <button type="button" className="audit-button" disabled={!test} onClick={() => {
          void session.flush().then(() => setStatus('Saved on this device.'), error => setStatus(error instanceof Error ? error.message : 'The test was not saved.'))
        }}>Save test</button>
        <span role="status">{status}</span></div>
    </div>
  </section>
}
