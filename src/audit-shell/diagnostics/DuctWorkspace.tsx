import { valueOf } from '../../domain/audit/fields'
import { ductTestSchema, type AuditJob } from '../../domain/audit/model'
import type { AtticSession } from '../envelope/AtticSession'
import { FieldSection, Linked, Reading, TestFields, TestSummary, Text } from './DiagnosticEditor'
import { latest, type Option } from './diagnosticOptions'
import { TestIntro } from './TestIntro'
import { DiagnosticRecords } from './DiagnosticRecords'

export function DuctWorkspace({ job, session }: { job: AuditJob; session: AtticSession }) {
  const systems: Option[] = job.distributionSystems.flatMap((record, index) => {
    const type = valueOf(record.type)
    return type && type !== 'ducted' && type !== 'other' ? [] :
      [[record.id, valueOf(record.name) ?? `Distribution system ${index + 1}`]]
  })
  return <>
    <TestIntro picture="test-duct" readings={[
      { label: 'Latest total leakage', value: latest(job.testing.ductTests.map(item => item.total)), unit: 'CFM' },
      { label: 'Latest to outside', value: latest(job.testing.ductTests.map(item => item.outside)), unit: 'CFM' },
      { label: 'At pressure', value: latest(job.testing.ductTests.map(item => item.pressure)), unit: 'Pa' },
    ]}><p>Total leakage and leakage to outside are separate measurements. Existing HVAC distribution observations remain the source for previously recorded readings and estimates.</p></TestIntro>
    {job.distributionSystems.filter(system => valueOf(system.leakage.method) || valueOf(system.leakage.flow)).map((system, index) => {
      const flow = valueOf(system.leakage.flow)
      const pressure = valueOf(system.leakage.pressure)
      return <p key={system.id}>{valueOf(system.name) ?? `Distribution system ${index + 1}`} · HVAC record:
        {' '}{valueOf(system.leakage.context)?.replaceAll('_', ' ') ?? 'context unspecified'}
        {flow && 'value' in flow && ` · ${flow.value} CFM`}
        {pressure && 'value' in pressure && ` at ${pressure.value} Pa`}</p>
    })}
    <DiagnosticRecords title="Duct Leakage Tests" singular="Duct Test" collection="ductTests" session={session} entries={job.testing.ductTests}
      create={ductTestSchema.create} update={draft => draft.testing.ductTests}
      validate={record => {
        if (!systems.some(([id]) => id === valueOf(record.distributionId))) throw new Error('Select an eligible existing distribution system.')
        if ((valueOf(record.normalizedTotal) || valueOf(record.normalizedOutside)) && !valueOf(record.normalizationReference)?.trim())
          throw new Error('Document the source and reference pressure for normalized readings.')
      }}
      summary={record => {
        const total = valueOf(record.total)
        const outside = valueOf(record.outside)
        return <><strong>{systems.find(([id]) => id === valueOf(record.distributionId))?.[1] ?? 'Previously linked distribution'}</strong>
          <TestSummary record={record} />
          {record.status === 'performed' && <p>{[total?.kind === 'exact' && `${total.value} CFM total`,
            outside?.kind === 'exact' && `${outside.value} CFM to outside`].filter(Boolean).join(' · ')}</p>}</>
      }}
      fields={(record, change) => <>
        <FieldSection title="System"><Linked label="Distribution system" required options={systems} field={record.distributionId} set={v => change('distributionId', v)} /></FieldSection>
        <TestFields record={record} change={change} />
        {(record.status === 'performed' || record.status === 'unable') && <><FieldSection title="Readings">
          <Reading label="Actual test pressure" units={['pa']} signed field={record.pressure} set={v => change('pressure', v)} />
          <Reading label="Measured total leakage" units={['cfm']} field={record.total} set={v => change('total', v)} />
          <Reading label="Measured leakage to outside" units={['cfm']} field={record.outside} set={v => change('outside', v)} />
          </FieldSection><FieldSection title="Estimated results" note="Give the method and reference pressure with any estimate.">
          <Reading label="Estimated / normalized total leakage" source="imported" units={['cfm']} field={record.normalizedTotal} set={v => change('normalizedTotal', v)} />
          <Reading label="Estimated / normalized leakage to outside" source="imported" units={['cfm']} field={record.normalizedOutside} set={v => change('normalizedOutside', v)} />
          <Text label="Normalization method and reference pressure" field={record.normalizationReference} set={v => change('normalizationReference', v)} />
        </FieldSection></>}
        <FieldSection title="Observations"><Text label="Visual leakage observation" field={record.visualLeakage} set={v => change('visualLeakage', v)} />
        <Text label="Notes / test conditions" multiline field={record.notes} set={v => change('notes', v)} /></FieldSection>
      </>} />
  </>
}
