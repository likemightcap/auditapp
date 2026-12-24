import { answered, valueOf } from '../../domain/audit/fields'
import { safetySchema, type AuditJob } from '../../domain/audit/model'
import { dispositions, safetyCategories } from '../../domain/audit/safetyCatalog'
import { safetyObservations } from '../../domain/options/catalogs'
import { BATH_FAN_LINK, improperBathFans, isBathFanFinding } from '../../domain/building/bathFans'
import type { AtticSession } from '../envelope/AtticSession'
import { Icon } from '../Icon'
import { TestIntro } from './TestIntro'
import { useState } from 'react'
import { Choice, FieldSection, Linked, RecordEditor, Text } from './DiagnosticEditor'
import type { Option } from './diagnosticOptions'

type Concern = AuditJob['testing']['safety'][number]
type Code = typeof safetyCategories[number]['concerns'][number][0]
type Details = NonNullable<Concern['details']>
const sources = [['suspected', 'Suspected'], ['visual', 'Visually observed'], ['occupant', 'Occupant reported'], ['documented', 'Measured / documented']] as const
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
  const [editing, setEditing] = useState<{ record: Concern; label: string; category: string } | null>(null)
  // Opens the details first. Nothing is recorded until they are confirmed.
  const open = (code: Code | undefined, saved: Concern | undefined, label: string, category: string) => {
    const record = saved ? structuredClone(saved) : safetySchema.create()
    if (!saved && code) record.observation = answered(code)
    record.present = answered(true)
    record.details ??= newDetails()
    setEditing({ record, label, category })
  }
  const store = (record: Concern) => session.saveModal(draft => {
    const list = draft.testing.safety, index = list.findIndex(item => item.id === record.id)
    const next = structuredClone(record)
    if (next.details) next.details.updatedAt = new Date().toISOString()
    if (index < 0) list.push(next)
    else list[index] = next
  })
  // Clearing takes the finding off the list and keeps everything written about it.
  const clear = (id: string) => session.saveModal(draft => {
    const record = draft.testing.safety.find(item => item.id === id)
    if (!record) throw new Error('Concern not found.')
    record.present = answered(false)
    if (record.details) record.details.updatedAt = new Date().toISOString()
  })
  const improperFans = improperBathFans(job)
  const summary = (record: Concern, label: string, category: string) => {
    const { details } = record
    const facts = [details && sources.find(([id]) => id === details.source)?.[1], details && valueOf(details.location),
      details && details.disposition !== 'documented' && dispositions.find(([id]) => id === details.disposition)?.[1]].filter(Boolean)
    return <button type="button" key={record.id} className="audit-finding" data-disposition={details?.disposition} onClick={() => open(undefined, record, label, category)}
      aria-label={`${label}: edit finding`}>
      <span><strong>{label}</strong>{facts.length > 0 && <small>{facts.join(' · ')}</small>}
        {valueOf(record.notes) && <small className="audit-finding-notes">{valueOf(record.notes)}</small>}</span><Icon name="edit" /></button>
  }
  const fanLinked = (record: Concern) => isBathFanFinding(record) && improperFans > 0
  return <>
    {urgent && <p className="audit-diagnostic-urgent" role="alert">If an immediate hazard is suspected, stop testing. For suspected dangerous CO, move to fresh air and call emergency services. For a suspected gas leak, leave and call emergency services or the fuel utility from a safe location. Respond before entering more data.</p>}
    <TestIntro picture="test-safety" readings={[
      { label: 'Concerns selected', value: String(testing.safety.filter(record => valueOf(record.present) === true).length) },
      { label: 'Categories reviewed', value: `${safetyCategories.filter(category => testing.safetyReviews.some(entry => entry.category === category.id && entry.status !== 'not_reviewed') ||
        testing.safety.some(record => valueOf(record.present) === true && category.concerns.some(([code]) => code === valueOf(record.observation)))).length} of ${safetyCategories.length}` },
    ]}><p>Tap a concern to describe it. Clearing a finding keeps its saved details; an empty list does not establish safety.</p></TestIntro>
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
          return <button type="button" key={id} className="audit-button audit-button-secondary" aria-pressed={selected} aria-haspopup="dialog" onClick={() => open(id, existing, label, category.title)}>{label}</button>
        })}</div>
        {active.length > 0 && <div className="audit-findings" role="group" aria-label={`${category.title} findings`}>
          {active.map(record => summary(record, category.concerns.find(([id]) => id === valueOf(record.observation))?.[1] ?? 'Concern', category.title))}</div>}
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
          {summary(record, safetyObservations.find(item => item.code === valueOf(record.observation))?.label ?? 'Unclassified concern', 'Previously recorded observation')}
        </section>)}
    </div>
    {editing && <RecordEditor<Concern> key={editing.record.id} initial={editing.record} title={editing.label} saveLabel="Confirm finding" close={() => setEditing(null)} save={store}
      aside={(run, saving) => valueOf(testing.safety.find(item => item.id === editing.record.id)?.present ?? { state: 'unanswered' }) === true && !fanLinked(editing.record) &&
        <button type="button" className="audit-attic-delete" disabled={saving} onClick={() => run(() => clear(editing.record.id))}>Clear finding</button>}
      fields={(record, set) => {
        const details = record.details ?? newDetails()
        const detail = <K extends keyof Details>(key: K, value: Details[K]) => set('details', { ...details, [key]: value })
        return <>
          {fanLinked(record) && <p className="audit-diagnostic-intro">Selected from Building &rsaquo; Systems: {improperFans} bath {improperFans === 1 ? 'fan needs' : 'fans need'} proper venting
            and/or insulation. Change that answer to clear this finding.</p>}
          <FieldSection title={editing.category}>
            <Text label="What was found" multiline field={record.notes} set={value => set('notes', value)} />
            <Text label="Location" field={details.location} set={value => detail('location', value)} />
          </FieldSection>
          <FieldSection title="Source and follow-up">
            <Choice label="How it was identified" value={details.source} options={sources} set={value => detail('source', value)} />
            <Choice label="Disposition" value={details.disposition} options={dispositions} set={value => detail('disposition', value)} />
            {references.length > 0 && <Linked label="Related observation or record" options={references} field={details.relatedRecord} set={value => detail('relatedRecord', value)} />}
          </FieldSection>
          {details.disposition === 'immediate' && <p className="audit-diagnostic-urgent" role="alert">If an immediate hazard is suspected, stop and respond from a safe location before entering more data.</p>}
        </>
      }} />}
  </>
}
