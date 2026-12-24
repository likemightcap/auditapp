import { answered, valueOf } from '../../domain/audit/fields'
import { ventilationSchema, type AuditJob } from '../../domain/audit/model'
import { operatingSchedules, ventilationTypes } from '../../domain/options/catalogs'
import type { AtticSession, AtticSnapshot } from '../envelope/AtticSession'
import { Choice, FieldSection, Linked, Reading, Text } from './DiagnosticEditor'
import { DiagnosticRecords } from './DiagnosticRecords'
import { concernOptions, latest } from './diagnosticOptions'
import { TestIntro } from './TestIntro'
import { blowerResult } from './blowerMath'

const fanTypes = [
  ['bathroom', 'Bathroom Exhaust Fan', 'exhaust'], ['kitchen', 'Kitchen Exhaust Fan', 'exhaust'],
  ['laundry', 'Laundry / Utility Exhaust', 'exhaust'], ['whole_exhaust', 'Whole-House Exhaust Ventilation', 'exhaust'],
  ['whole_supply', 'Whole-House Supply Ventilation', 'supply'], ['hrv', 'Heat Recovery Ventilator (HRV)', 'hrv'],
  ['erv', 'Energy Recovery Ventilator (ERV)', 'erv'], ['other', 'Other', 'other'],
] as const
export function VentilationWorkspace({ job, session, map }: { job: AuditJob; session: AtticSession; map: AtticSnapshot['map'] }) {
  const bedrooms = valueOf(job.household.bedrooms)
  const area = valueOf(job.building.conditionedArea)
  const blower = job.testing.blowerTests.map(blowerResult).filter(result => result !== null)
  return <>
    <TestIntro picture="test-vent" readings={[
      { label: 'Latest measured airflow', value: latest(job.testing.ventilation.map(item => item.airflow)), unit: 'CFM' },
      { label: 'Fans recorded', value: String(job.testing.ventilation.length) },
    ]}>
      <p>Bedrooms: {bedrooms ?? 'not entered'} · Conditioned area: {area && 'value' in area ? `${area.value} sq ft (Building)` :
        map?.conditionedArea.status === 'valid' ? `${map.conditionedArea.value.toFixed(1)} sq ft (Home Layout)` : 'not entered'}</p>
      <p>{blower.length} blower door {blower.length === 1 ? 'record has' : 'records have'} a CFM50 result. No ASHRAE 62.2 compliance calculation is configured.</p>
      <Choice label="Ventilation systems observed" value={valueOf(job.testing.ventilationPresent) === true ? 'yes' : valueOf(job.testing.ventilationPresent) === false ? 'no' : ''}
        options={[[ '', 'Not yet reviewed'], ['yes', 'Present'], ['no', 'None observed']]} set={value => session.edit(draft => {
          draft.testing.ventilationPresent = value ? answered(value === 'yes') : { state: 'unanswered' }
        })} />
    </TestIntro>
    <DiagnosticRecords title="Ventilation Equipment" singular="Fan" collection="ventilation" session={session} entries={job.testing.ventilation}
      create={ventilationSchema.create} update={draft => draft.testing.ventilation}
      summary={(record, index) => <><strong>{fanTypes.find(([id]) => id === valueOf(record.category))?.[1] ??
        ventilationTypes.find(entry => entry.code === valueOf(record.type))?.label ?? `Ventilation record ${index + 1}`}</strong>
        <p>{valueOf(record.location) ?? 'Location not entered'}</p></>}
      fields={(record, change) => <>
        <FieldSection title="Fan"><Choice label="Ventilation type" value={valueOf(record.category) ?? ''} options={[
          ['', ventilationTypes.find(entry => entry.code === valueOf(record.type))?.label ?? 'Select...'],
          ...fanTypes.map(([id, label]) => [id, label] as const),
        ]} set={value => {
          const selected = fanTypes.find(([id]) => id === value)
          if (selected) { change('category', answered(selected[0])); change('type', answered(selected[2])) }
        }} />
        <Text label="Location" field={record.location} set={v => change('location', v)} />
        <Linked label="Operational status" field={record.operational} set={v => change('operational', v)}
          options={[[ 'operating', 'Observed operating'], ['not_operating', 'Did not operate during check'], ['not_tested', 'Not tested']]} />
        </FieldSection><FieldSection title="Airflow and termination"><Reading label="Rated airflow" source="manual" units={['cfm']} field={record.rated} set={v => change('rated', v)} />
        <Reading label="Measured airflow" units={['cfm']} field={record.airflow} set={v => change('airflow', v)} />
        {valueOf(record.type) !== 'supply' && <Text label="Exhaust / termination location" field={record.termination} set={v => change('termination', v)} />}
        </FieldSection><FieldSection title="Schedule and power"><Choice label="Operating schedule" value={valueOf(record.schedule) ?? ''} options={[
          ['', 'Select...'], ...operatingSchedules.map(({ code, label }) => [code, label] as const),
        ]} set={value => {
          if (value === 'continuous' || value === 'intermittent') change('schedule', answered(value))
          else change('schedule', { state: 'unanswered' })
        }} />
        <Text label="Schedule details" field={record.scheduleNotes} set={v => change('scheduleNotes', v)} />
        {valueOf(record.schedule) === 'intermittent' && <>
          <Reading label="Cycle frequency" units={['hours']} source="manual" field={record.cycleFrequency} set={v => change('cycleFrequency', v)} />
          <Reading label="Cycle duration" units={['hours']} source="manual" field={record.cycleDuration} set={v => change('cycleDuration', v)} />
        </>}
        <Reading label="Fan power" units={['watts']} source="manual" field={record.fanPower} set={v => change('fanPower', v)} />
        {(valueOf(record.type) === 'hrv' || valueOf(record.type) === 'erv') &&
          <Reading label="Sensible recovery efficiency" units={['percent']} max={100} source="manual"
            field={record.sensibleRecoveryEfficiency} set={v => change('sensibleRecoveryEfficiency', v)} />}
        {valueOf(record.type) === 'erv' && <Reading label="Total recovery efficiency" units={['percent']} max={100} source="manual"
          field={record.totalRecoveryEfficiency} set={v => change('totalRecoveryEfficiency', v)} />}
        </FieldSection><FieldSection title="Finding"><Linked label="Related Health & Safety observation" options={concernOptions(job)} field={record.concernId} set={v => change('concernId', v)} />
        <Text label="Notes" multiline field={record.notes} set={v => change('notes', v)} /></FieldSection>
      </>} />
  </>
}
