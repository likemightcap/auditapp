import { answered, valueOf } from '../../domain/audit/fields'
import { cazSchema, combustionApplianceSchema, combustionTestSchema, screeningSchema, zoneAssessmentSchema, type AuditJob } from '../../domain/audit/model'
import { dispositions } from '../../domain/audit/safetyCatalog'
import { fuels } from '../../domain/options/catalogs'
import type { AtticSession } from '../envelope/AtticSession'
import { Choice, FieldSection, Linked, Reading, TestFields, TestSummary, Text } from './DiagnosticEditor'
import { DiagnosticRecords } from './DiagnosticRecords'
import { TestIntro } from './TestIntro'
import { concernOptions, latest, type Option } from './diagnosticOptions'
function equipmentOptions(job: AuditJob): Option[] {
  const combustion = (fuel: string | undefined) => fuel !== undefined && ['natural_gas', 'propane', 'fuel_oil', 'wood', 'pellets', 'coal', 'kerosene'].includes(fuel)
  const hvac = job.hvacSystems.flatMap((record, index): Option[] => combustion(valueOf(record.heating.fuel)) ?
    [[record.id, valueOf(record.name) ?? `${valueOf(record.identity.manufacturer) ?? 'Heating equipment'} ${index + 1}`]] : [])
  const water = job.waterHeaters.flatMap((record, index): Option[] => combustion(valueOf(record.fuel)) ?
    [[record.id, valueOf(record.name) ?? `Water heater ${index + 1}`]] : [])
  return [...hvac, ...water]
}
const configurations = [
  ['unknown', 'Not specified'], ['draft_hood', 'Draft hood / natural draft'], ['fan_assisted', 'Fan assisted'],
  ['sealed', 'Sealed / direct vent'], ['unvented', 'Unvented appliance'], ['oven', 'Gas oven'], ['other', 'Other'],
] as const
export function CombustionWorkspace({ job, session }: { job: AuditJob; session: AtticSession }) {
  const { testing } = job
  const concerns = concernOptions(job)
  const equipment = equipmentOptions(job)
  const zones: Option[] = testing.caz.map((zone, index) => [zone.id, valueOf(zone.name) ?? `Zone ${index + 1}`])
  const additional: Option[] = testing.combustionAppliances.map((record, index) =>
    [record.id, valueOf(record.name) ?? `Additional appliance ${index + 1}`])
  const urgent = valueOf(job.building.cooking.suspectedFuelLeak) === true || testing.screening.some(record =>
    record.leak === 'detected' || record.leak === 'suspected' || valueOf(record.disposition) === 'immediate') ||
    testing.safety.some(record => valueOf(record.present) === true && (record.details?.disposition === 'immediate' ||
      valueOf(record.observation) === 'gas_leak_concern'))
  return <>
    {urgent && <p className="audit-diagnostic-urgent" role="alert">Stop testing if an immediate hazard is suspected. Respond from a safe location before entering more data.</p>}
    <TestIntro picture="test-combustion" readings={[
      { label: 'Latest ambient CO', value: latest(testing.screening.map(item => item.ambientCo)), unit: 'ppm' },
      { label: 'Latest flue CO', value: latest(testing.combustionTests.map(item => item.measuredCo)), unit: 'ppm' },
      { label: 'Latest draft', value: latest(testing.combustionTests.map(item => item.draft)), unit: 'Pa' },
    ]}><p>Record instrument results and qualified auditor assessments. This workspace does not determine whether an appliance or home is safe.</p></TestIntro>
    <DiagnosticRecords title="Ambient CO & Fuel Leak Screening" singular="Screening" collection="screening" entries={testing.screening} session={session}
      create={screeningSchema.create} update={draft => draft.testing.screening}
      summary={record => {
        const ambient = valueOf(record.ambientCo)
        return <><strong>{valueOf(record.location) ?? 'Screening'}</strong><TestSummary record={record} />
          {ambient?.kind === 'exact' && <p>{ambient.value} ppm ambient CO</p>}</>
      }}
      fields={(record, change) => <>
        <TestFields record={record} change={change} />
        <FieldSection title="Location and leak check">
        <Text label="Measurement location" field={record.location} set={v => change('location', v)} />
        <Text label="Conditions" field={record.conditions} set={v => change('conditions', v)} />
        <Choice label="Fuel leak observation" value={record.leak} options={[
          ['not_assessed', 'Not assessed'], ['suspected', 'Suspected'], ['detected', 'Detected'], ['not_detected', 'Not detected during screening'],
        ]} set={v => change('leak', v)} />
        {(record.leak === 'suspected' || record.leak === 'detected' || valueOf(record.disposition) === 'immediate') &&
          <p className="audit-diagnostic-urgent" role="alert">Stop testing if an immediate hazard is suspected. Respond from a safe location before documenting the finding.</p>}
        </FieldSection>
        {(record.status === 'performed' || record.status === 'unable') && <FieldSection title="Readings">
          <Reading label="Ambient carbon monoxide" units={['ppm']} field={record.ambientCo} set={v => change('ambientCo', v)} />
          <Reading label="Fuel instrument reading" units={['percent_lel', 'ppm', 'percent_volume']} field={record.fuelReading} set={v => change('fuelReading', v)} />
        </FieldSection>}
        <FieldSection title="Finding">
        <Linked label="Safety disposition" field={record.disposition} options={dispositions} set={v => change('disposition', v)} />
        <Linked label="Related Health & Safety observation" field={record.concernId} options={concerns} set={v => change('concernId', v)} />
        <Text label="Notes" multiline field={record.notes} set={v => change('notes', v)} />
        </FieldSection>
      </>} />
    <DiagnosticRecords title="Combustion Appliance Zones" singular="Zone" collection="caz" entries={testing.caz} session={session}
      create={cazSchema.create} update={draft => draft.testing.caz}
      validate={(zone, draft) => {
        if (draft.testing.caz.some(other => other.id !== zone.id &&
          other.equipmentIds.some(id => zone.equipmentIds.includes(id))))
          throw new Error('An appliance is already assigned to another zone.')
        if (draft.testing.combustionTests.some(test => {
          const equipmentId = valueOf(test.equipmentId)
          return valueOf(test.zoneId) === zone.id && equipmentId && !zone.equipmentIds.includes(equipmentId)
        })) throw new Error('Move or remove the related combustion tests before unlinking that equipment.')
      }}
      validateDelete={(zone, draft) => {
        if ([...draft.testing.zoneAssessments, ...draft.testing.combustionTests, ...draft.testing.combustionAppliances]
          .some(test => valueOf(test.zoneId) === zone.id))
          throw new Error('Move or remove the related appliances and test records before deleting this zone.')
      }}
      summary={(zone, index) => <><strong>{valueOf(zone.name) ?? `Zone ${index + 1}`}</strong>
        <p>{[...zone.equipmentIds.map(id => equipment.find(([key]) => key === id)?.[1] ?? 'Previously linked equipment'),
          ...testing.combustionAppliances.filter(record => valueOf(record.zoneId) === zone.id).map(record => valueOf(record.name))]
          .filter(Boolean).join(', ') || 'No equipment linked'}</p></>}
      fields={(zone, change) => <>
        <FieldSection title="Zone"><Text label="Zone name / location" field={zone.name} required set={v => change('name', v)} />
        <Text label="Applicable test standard and edition" field={zone.testStandard} set={v => change('testStandard', v)} /></FieldSection>
        <fieldset><legend>Existing combustion equipment</legend>
          {[...equipment, ...zone.equipmentIds.filter(id => !equipment.some(([key]) => key === id)).map(id => [id, 'Previously linked equipment'] as const)]
            .map(([id, name]) => <label key={id} className="audit-diagnostic-checkbox">
              <input type="checkbox" checked={zone.equipmentIds.includes(id)} onChange={event => change('equipmentIds',
                event.currentTarget.checked ? [...zone.equipmentIds, id] : zone.equipmentIds.filter(key => key !== id))} />{name}
            </label>)}
        </fieldset>
        <Text label="Zone notes" multiline field={zone.notes} set={v => change('notes', v)} />
      </>} />
    <DiagnosticRecords title="Additional Combustion Appliances" singular="Appliance" collection="combustionAppliances" entries={testing.combustionAppliances} session={session}
      create={combustionApplianceSchema.create} update={draft => draft.testing.combustionAppliances}
      validate={(record, draft) => {
        if (!draft.testing.caz.some(zone => zone.id === valueOf(record.zoneId))) throw new Error('Select an existing zone.')
        if (!valueOf(record.name)?.trim()) throw new Error('Enter an appliance name.')
        if (draft.testing.combustionTests.some(test => valueOf(test.equipmentId) === record.id &&
          valueOf(test.zoneId) !== valueOf(record.zoneId))) throw new Error('Move or remove the related tests before changing this zone.')
      }}
      validateDelete={(record, draft) => {
        if (draft.testing.combustionTests.some(test => valueOf(test.equipmentId) === record.id))
          throw new Error('Move or remove the related tests before deleting this appliance.')
      }}
      summary={record => <><strong>{valueOf(record.name)}</strong>
        <p>{zones.find(([id]) => id === valueOf(record.zoneId))?.[1] ?? 'Previously linked zone'}</p></>}
      fields={(record, change) => <>
        <Linked label="Zone" required options={zones} field={record.zoneId} set={v => change('zoneId', v)} />
        <label>Appliance name<input list="audit-diagnostic-appliance-types" required
          value={valueOf(record.name) ?? ''} onChange={event => change('name', event.currentTarget.value ?
            answered(event.currentTarget.value) : { state: 'unanswered' })} />
          <datalist id="audit-diagnostic-appliance-types">{['Furnace', 'Boiler', 'Water Heater', 'Gas Range / Oven', 'Gas Dryer', 'Fireplace', 'Other']
            .map(value => <option key={value} value={value} />)}</datalist></label>
        <Choice label="Fuel" value={valueOf(record.fuel) ?? ''} options={[
          ['', 'Not specified'], ...fuels.filter(item => item.code !== 'electricity' && item.code !== 'none')
            .map(item => [item.code, item.label] as const),
        ]} set={value => { change('fuel', value ? answered(value) : { state: 'unanswered' }) }} />
        <Text label="Notes" multiline field={record.notes} set={v => change('notes', v)} />
      </>} />
    <DiagnosticRecords title="CAZ Pressure & Configuration" singular="Zone Assessment" collection="zoneAssessments" entries={testing.zoneAssessments} session={session}
      create={zoneAssessmentSchema.create} update={draft => draft.testing.zoneAssessments}
      validate={(record, draft) => {
        if (!draft.testing.caz.some(zone => zone.id === valueOf(record.zoneId))) throw new Error('Select an existing zone.')
      }}
      summary={record => <><strong>{zones.find(([id]) => id === valueOf(record.zoneId))?.[1] ?? 'Zone assessment'}</strong><TestSummary record={record} /></>}
      fields={(record, change) => <>
        <FieldSection title="Zone"><Linked label="Zone" required options={zones} field={record.zoneId} set={v => change('zoneId', v)} /></FieldSection>
        <TestFields record={record} change={change} />
        {(record.status === 'performed' || record.status === 'unable') && <FieldSection title="Pressures" note="Readings are relative to the reference. Use ± to change the sign.">
          <Reading label="Natural-condition pressure" signed units={['pa']} field={record.naturalPressure} set={v => change('naturalPressure', v)} />
          <Reading label="Configured / worst-case pressure" signed units={['pa']} field={record.configuredPressure} set={v => change('configuredPressure', v)} />
          <Reading label="Baseline or reference pressure" signed units={['pa']} field={record.baseline} set={v => change('baseline', v)} />
        </FieldSection>}
        <FieldSection title="Configuration and size"><Text label="Test configuration / reference" field={record.configuration} set={v => change('configuration', v)} />
        <Reading label="Zone length" units={['ft', 'in']} source="manual" field={record.length} set={v => change('length', v)} />
        <Reading label="Zone width" units={['ft', 'in']} source="manual" field={record.width} set={v => change('width', v)} />
        <Reading label="Zone height" units={['ft', 'in']} source="manual" field={record.height} set={v => change('height', v)} />
        <Text label="Original Total CAZ Dimension (verbatim, optional)" field={record.rawDimension} set={v => change('rawDimension', v)} /></FieldSection>
        <Text label="Notes" multiline field={record.notes} set={v => change('notes', v)} />
      </>} />
    <DiagnosticRecords title="Appliance-Specific Combustion Tests" singular="Combustion Test" collection="combustionTests" entries={testing.combustionTests} session={session}
      create={combustionTestSchema.create} update={draft => draft.testing.combustionTests}
      validate={(record, draft) => {
        const zone = draft.testing.caz.find(zone => zone.id === valueOf(record.zoneId))
        if (!zone) throw new Error('Select an existing zone.')
        const equipmentId = valueOf(record.equipmentId)
        if (!equipmentId || (!zone.equipmentIds.includes(equipmentId) && !draft.testing.combustionAppliances.some(appliance =>
          appliance.id === equipmentId && valueOf(appliance.zoneId) === zone.id)))
          throw new Error('Select an appliance assigned to this zone. Add it to the zone first if needed.')
      }}
      summary={record => <><strong>{[...equipment, ...additional].find(([id]) => id === valueOf(record.equipmentId))?.[1] ?? 'Combustion test'}</strong>
        <TestSummary record={record} /></>}
      fields={(record, change) => <>
        <FieldSection title="Appliance"><Linked label="Combustion appliance zone" required options={zones} field={record.zoneId} set={v => {
          change('zoneId', v)
          if (valueOf(record.zoneId) !== valueOf(v)) change('equipmentId', { state: 'unanswered' })
        }} />
        <Linked label="Existing equipment" required options={[...equipment.filter(([id]) =>
          testing.caz.find(zone => zone.id === valueOf(record.zoneId))?.equipmentIds.includes(id)),
          ...additional.filter(([id]) => testing.combustionAppliances.some(item => item.id === id &&
            valueOf(item.zoneId) === valueOf(record.zoneId)))]}
          field={record.equipmentId} set={v => change('equipmentId', v)} /></FieldSection>
        <TestFields record={record} change={change} />
        <FieldSection title="Appliance and venting"><Choice label="Appliance / vent configuration" options={configurations} value={record.configuration} set={v => change('configuration', v)} />
        <Text label="Operating status" field={record.operating} set={v => change('operating', v)} />
        <Text label="Venting assessment" field={record.venting} set={v => change('venting', v)} />
        <Text label="Combustion air assessment" field={record.combustionAir} set={v => change('combustionAir', v)} /></FieldSection>
        {(record.status === 'performed' || record.status === 'unable') && <FieldSection title="Readings">
          {(record.configuration === 'draft_hood' || record.configuration === 'fan_assisted') && <>
            <Text label="Spillage observation" field={record.spillage} set={v => change('spillage', v)} />
            <Reading label="Spillage duration" units={['seconds']} field={record.spillageDuration} set={v => change('spillageDuration', v)} />
            <Reading label="Draft pressure" signed units={['pa']} field={record.draft} set={v => change('draft', v)} />
          </>}
          <Reading label={record.configuration === 'oven' ? 'Oven CO as measured' : 'Flue CO as measured'} units={['ppm']} field={record.measuredCo} set={v => change('measuredCo', v)} />
          <Reading label="Air-free CO (instrument or documented result)" units={['ppm']} field={record.airFreeCo} set={v => change('airFreeCo', v)} />
          <Reading label="Oxygen" units={['percent']} max={100} field={record.oxygen} set={v => change('oxygen', v)} />
          {record.configuration !== 'oven' && record.configuration !== 'unvented' && <>
            <Reading label="Stack temperature" signed units={['deg_f', 'deg_c']} field={record.stackTemperature} set={v => change('stackTemperature', v)} />
            <Reading label="Instrument-reported combustion efficiency" units={['percent']} max={100} field={record.efficiency} set={v => change('efficiency', v)} />
          </>}
        </FieldSection>}
        <FieldSection title="Finding"><Linked label="Auditor disposition" field={record.disposition} options={dispositions} set={v => change('disposition', v)} />
        <Linked label="Related Health & Safety observation" field={record.concernId} options={concerns} set={v => change('concernId', v)} />
        <Text label="Notes" multiline field={record.notes} set={v => change('notes', v)} /></FieldSection>
      </>} />
  </>
}
