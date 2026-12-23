import { answered, valueOf } from '../../domain/audit/fields'
import { safetySchema, type AuditJob } from '../../domain/audit/model'
import { dispositions, safetyCategories } from '../../domain/audit/safetyCatalog'
import { safetyObservations } from '../../domain/options/catalogs'
import { BATH_FAN_LINK, EXHAUST_TERMINATION_FINDING, improperBathFans, isBathFanFinding } from '../../domain/building/bathFans'
import type { AtticSession } from '../envelope/AtticSession'
import { Icon } from '../Icon'
import { TestIntro } from './TestIntro'
import { Linked } from './DiagnosticEditor'
import type { Option } from './diagnosticOptions'

type Concern = AuditJob['testing']['safety'][number]
type Details = NonNullable<Concern['details']>
const newDetails = (): Details => {
  const time = new Date().toISOString()
  return { source: 'suspected', location: { state: 'unanswered' }, relatedRecord: { state: 'unanswered' },
    disposition: 'documented', createdAt: time, updatedAt: time, evidenceIds: [] }
}
const alarmStates = ['Present, operation not tested', 'Apparent deficiency', 'Missing', 'Operated during test', 'Did not operate during test', 'Not inspected']
const reviewStates = [
  ['not_reviewed', 'Not Yet Reviewed'], ['none_observed', 'No Concerns Observed'], ['not_inspected', 'Not Inspected'],
] as const

export function SafetyWorkspace({ job, session }: { job: AuditJob; session: AtticSession }) {
  const { testing } = job
  const fuelLeak = valueOf(job.building.cooking.suspectedFuelLeak) === true
  const urgent = fuelLeak || testing.safety.some(record => valueOf(record.present) === true &&
    (valueOf(record.observation) === 'gas_leak_concern' || record.details?.disposition === 'immediate')) ||
    testing.screening.some(record => record.leak === 'detected' || record.leak === 'suspected' || valueOf(record.disposition) === 'immediate')
  const references: Option[] = [
    ...(fuelLeak ? [['/building/cooking/suspectedFuelLeak', 'Building: suspected cooking-fuel leak'] as const] : []),
    ...(improperBathFans(job) > 0 ? [[BATH_FAN_LINK, 'Building: bath fans'] as const] : []),
    ...job.envelope.ceilings.map((record, index): Option => [record.id, `Envelope: attic/ceiling ${index + 1}`]),
    ...job.envelope.foundations.map((record, index): Option => [record.id, `Envelope: foundation ${index + 1}`]),
    ...job.hvacSystems.map((record, index): Option => [record.id, `HVAC: ${valueOf(record.name) ?? `system ${index + 1}`}`]),
    ...job.waterHeaters.map((record, index): Option => [record.id, `DHW: ${valueOf(record.name) ?? `water heater ${index + 1}`}`]),
    ...testing.ventilation.map((record, index): Option => [record.id, `Ventilation: ${valueOf(record.location) ?? `fan ${index + 1}`}`]),
  ]
  const editConcern = (id: string, change: (record: Concern, details: Details) => void) => session.edit(draft => {
    const record = draft.testing.safety.find(item => item.id === id)
    if (!record) throw new Error('Concern not found.')
    const details = record.details ?? newDetails()
    record.details = details
    change(record, details)
    details.updatedAt = new Date().toISOString()
  })
  const toggle = (code: typeof safetyCategories[number]['concerns'][number][0], current: Concern | undefined) => {
    if (current) {
      editConcern(current.id, record => { record.present = answered(valueOf(record.present) !== true) })
      return
    }
    session.edit(draft => {
      const record = safetySchema.create()
      record.observation = answered(code)
      record.present = answered(true)
      record.details = newDetails()
      draft.testing.safety.push(record)
    })
  }
  const improperFans = improperBathFans(job)
  const detailsEditor = (record: Concern, label: string) => <div className="audit-concern-details" key={record.id}>
    {isBathFanFinding(record) && improperFans > 0 && <p className="audit-diagnostic-intro">
      Selected from Building &rsaquo; Systems: {improperFans} bath {improperFans === 1 ? 'fan needs' : 'fans need'} proper venting
      and/or insulation. Change that answer to clear this finding.</p>}
    <label>{label} comment<textarea rows={2} placeholder="Describe location, condition, or additional details..."
      value={valueOf(record.notes) ?? ''} onChange={event => {
        const value = event.currentTarget.value
        editConcern(record.id, item => { item.notes = value ? answered(value) : { state: 'unanswered' } })
      }} /></label>
    <details>
      <summary>Source and follow-up</summary>
      <label>Observation source<select value={record.details?.source ?? ''} onChange={event => {
        const value = event.currentTarget.value
        if (value === 'suspected' || value === 'visual' || value === 'occupant' || value === 'documented')
          editConcern(record.id, (_, detail) => { detail.source = value })
      }}>{!record.details && <option value="">Not recorded</option>}<option value="suspected">Suspected</option><option value="visual">Visually observed</option>
        <option value="occupant">Occupant reported</option><option value="documented">Measured or documented</option></select></label>
      <label>Disposition<select value={record.details?.disposition ?? 'documented'} onChange={event => {
        const value = dispositions.find(([id]) => id === event.currentTarget.value)?.[0]
        if (value) editConcern(record.id, (_, detail) => { detail.disposition = value })
      }}>{dispositions.map(([id, title]) => <option key={id} value={id}>{title}</option>)}</select></label>
      <label>Location<input value={record.details ? valueOf(record.details.location) ?? '' : ''} onChange={event => {
        const value = event.currentTarget.value
        editConcern(record.id, (_, detail) => { detail.location = value ? answered(value) : { state: 'unanswered' } })
      }} /></label>
      {references.length > 0 && <Linked label="Related observation or record" options={references}
        field={record.details?.relatedRecord ?? { state: 'unanswered' }} set={value =>
          editConcern(record.id, (_, detail) => { detail.relatedRecord = value })} />}
    </details>
  </div>
  return <>
    {urgent && <p className="audit-diagnostic-urgent" role="alert">If an immediate hazard is suspected, stop testing. For suspected dangerous CO, move to fresh air and call emergency services. For a suspected gas leak, leave and call emergency services or the fuel utility from a safe location. Respond before entering more data.</p>}
    <TestIntro picture="test-safety" readings={[
      { label: 'Concerns selected', value: String(testing.safety.filter(record => valueOf(record.present) === true).length) },
      { label: 'Categories reviewed', value: `${safetyCategories.filter(category => testing.safetyReviews.some(entry => entry.category === category.id && entry.status !== 'not_reviewed') ||
        testing.safety.some(record => valueOf(record.present) === true && category.concerns.some(([code]) => code === valueOf(record.observation)))).length} of ${safetyCategories.length}` },
    ]}><p>Select observed or suspected concerns. Clearing a selection keeps its saved details; an empty list does not establish safety.</p></TestIntro>
    <div className="audit-diagnostics-grid">{safetyCategories.map(category => {
      const active = testing.safety.filter(record => valueOf(record.present) === true &&
        category.concerns.some(([code]) => code === valueOf(record.observation)))
      const status = testing.safetyReviews.find(entry => entry.category === category.id)?.status ?? 'not_reviewed'
      return <section className="audit-diagnostic-card" key={category.id}>
        <h3><Icon name={category.icon} />{category.title}</h3>
        <label>Category assessment<select disabled={active.length > 0} value={active.length ? 'identified' : status}
          onChange={event => {
            const next = reviewStates.find(([id]) => id === event.currentTarget.value)?.[0]
            if (next) session.edit(draft => {
              const reviews = draft.testing.safetyReviews
              const previous = reviews.find(entry => entry.category === category.id)
              if (previous) previous.status = next
              else reviews.push({ category: category.id, status: next })
            })
          }}><option value="identified" disabled>Concerns Identified</option>
          {reviewStates.map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label>
        <div className="audit-concern-choices">{category.concerns.map(([id, label]) => {
          const existing = testing.safety.find(record => valueOf(record.observation) === id && valueOf(record.present) === true)
            ?? testing.safety.find(record => valueOf(record.observation) === id)
          const selected = existing !== undefined && valueOf(existing.present) === true
          const bathFanLocked = id === EXHAUST_TERMINATION_FINDING && selected && improperFans > 0
          return <button type="button" key={id} className="audit-button audit-button-secondary" disabled={bathFanLocked}
            title={bathFanLocked ? 'Set by the bath fan answers in Building › Systems' : undefined}
            aria-pressed={selected} onClick={() => toggle(id, existing)}>{label}</button>
        })}</div>
        {active.map(record => detailsEditor(record, category.concerns.find(([id]) => id === valueOf(record.observation))?.[1] ?? 'Concern'))}
      </section>
    })}
      <section className="audit-diagnostic-card"><h3>Alarms & Radon Mitigation</h3>
        {([['smokeAlarm', 'Smoke alarms', alarmStates], ['coAlarm', 'CO alarms', alarmStates],
          ['radonMitigation', 'Radon mitigation', ['Present', 'Not observed', 'Not inspected']]] as const).map(([key, label, options]) =>
          <label key={key}>{label}<select value={valueOf(testing[key]) ?? ''} onChange={event => {
            const value = event.currentTarget.value
            session.edit(draft => { draft.testing[key] = value ? answered(value) : { state: 'unanswered' } })
          }}><option value="">Not yet reviewed</option>{options.map(option => <option key={option}>{option}</option>)}</select></label>)}
      </section>
      {testing.safety.filter(record => !safetyCategories.some(category =>
        category.concerns.some(([id]) => id === valueOf(record.observation)))).map(record =>
        <section className="audit-diagnostic-card" key={record.id}>
          <h3>Previously recorded observation</h3>
          {detailsEditor(record, safetyObservations.find(item => item.code === valueOf(record.observation))?.label ?? 'Unclassified concern')}
        </section>)}
    </div>
  </>
}
