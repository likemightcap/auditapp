import { answered, valueOf } from '../../domain/audit/fields'
import { blowerTestSchema, pressureObservationSchema, type AuditJob } from '../../domain/audit/model'
import type { AtticSession, AtticSnapshot } from '../envelope/AtticSession'
import { DiagnosticRecords } from './DiagnosticRecords'
import { FieldSection, Reading, TestFields, TestSummary, Text } from './DiagnosticEditor'
import { blowerResult } from './blowerMath'
import { BlowerBoard } from './BlowerBoard'

export function BlowerWorkspace({ job, session, map }: { job: AuditJob; session: AtticSession; map: AtticSnapshot['map'] }) {
  const area = map?.conditionedArea.status === 'valid' && map.conditionedArea.value > 0 ? map.conditionedArea.value : undefined
  const volume = map?.conditionedVolume.status === 'valid' && map.conditionedVolume.value > 0 ? map.conditionedVolume.value : undefined
  const legacy = valueOf(job.testing.airLeakage.cfm50)
  return <>
    <BlowerBoard job={job} session={session} map={map} />
    {legacy && <p>Previously recorded CFM50: {'value' in legacy ? legacy.value : `${legacy.lower}–${legacy.upper}`} CFM. This original observation is retained separately.</p>}
    <DiagnosticRecords title="Blower Door Tests" singular="Test" collection="blowerTests" session={session} entries={job.testing.blowerTests}
      create={blowerTestSchema.create} update={draft => draft.testing.blowerTests}
      validate={record => {
        if (valueOf(record.normalizedCfm50) && !valueOf(record.normalizationReference)?.trim())
          throw new Error('Document where the estimated CFM50 came from.')
      }}
      summary={(record, index) => {
        const result = blowerResult(record)
        return <><strong>Blower Door Test {index + 1}</strong><TestSummary record={record} />
          {result && <p>{result.cfm50} CFM50 ({result.source}){result.ach50 !== null && <> · {result.ach50.toFixed(2)} ACH50 (calculated)</>}</p>}</>
      }}
      fields={(record, change) => {
        const savedVolume = valueOf(record.volume)
        return <>
        <TestFields record={record} change={change} />
        {(record.status === 'performed' || record.status === 'unable') && <><FieldSection title="Readings" note="Depressurized readings are negative. Use ± to change the sign.">
          <Reading label="Actual building pressure" units={['pa']} signed field={record.pressure} set={v => change('pressure', v)} />
          <Reading label="Airflow at actual pressure" units={['cfm']} field={record.airflow} set={v => change('airflow', v)} />
          <Reading label="Baseline pressure" units={['pa']} signed field={record.baseline} set={v => change('baseline', v)} />
          <Text label="Fan configuration / range" field={record.fanConfiguration} set={v => change('fanConfiguration', v)} />
          </FieldSection><FieldSection title="Estimated CFM50" note="Only when the house could not reach 50 Pa, or another source gave the figure.">
          <Reading label="Independently estimated CFM50" source="imported" units={['cfm']} field={record.normalizedCfm50} set={v => change('normalizedCfm50', v)} />
          <Text label="Normalization method / source" required={Boolean(valueOf(record.normalizedCfm50))}
            field={record.normalizationReference} set={v => change('normalizationReference', v)} />
          </FieldSection><FieldSection title="Tested enclosure">
          {(area || volume) && <div className="audit-diagnostic-map">
            <strong>From Home Layout</strong><p>Use this only if the modeled enclosure matches the tested enclosure.</p>
            <button type="button" className="audit-button audit-button-secondary" onClick={() => {
              if (!map) return
              const provenance = { source: 'map_geometry' as const, reference: JSON.stringify(map.source), recordedAt: new Date().toISOString() }
              if (area) change('area', answered({ kind: 'exact', value: area, unit: 'sq_ft' }, provenance))
              if (volume) change('volume', answered({ kind: 'exact', value: volume, unit: 'cu_ft' }, provenance))
            }}>Use Home Layout values</button>
            <p>{area && `${area.toFixed(1)} sq ft`}{area && volume && ' · '}{volume && `${volume.toFixed(1)} cu ft`}</p>
          </div>}
          <Reading label="Test enclosure area" units={['sq_ft']} source="manual" field={record.area} set={v => change('area', v)} />
          <Reading label="Test enclosure volume" units={['cu_ft']} source="manual" field={record.volume} set={v => change('volume', v)} />
          {volume && savedVolume?.kind === 'exact' && Math.abs(savedVolume.value - volume) > 0.01 &&
            <p>Test volume differs from Home Layout. The test uses the saved enclosure volume.</p>}
          </FieldSection>
        </>}
        <FieldSection title="Target and notes">
          <Reading label="Proposed CFM50 target" units={['cfm']} source="manual" field={record.targetCfm50} set={v => change('targetCfm50', v)} />
          <Text label="Notes" multiline field={record.notes} set={v => change('notes', v)} />
        </FieldSection>
      </> }} />
    <DiagnosticRecords title="Zone Pressure Observations" singular="Pressure Reading" collection="pressures" session={session} entries={job.testing.pressures}
      create={pressureObservationSchema.create} update={draft => draft.testing.pressures}
      summary={record => <><strong>{valueOf(record.location) ?? 'Pressure observation'}</strong><p>{valueOf(record.reference) ?? 'Reference not entered'}</p></>}
      fields={(record, change) => <>
        <Text label="Location or zone" field={record.location} set={v => change('location', v)} />
        <Text label="Measurement reference" field={record.reference} set={v => change('reference', v)} />
        <Reading label="Pressure difference" units={['pa']} signed field={record.pressure} set={v => change('pressure', v)} />
        <Text label="Test conditions" field={record.conditions} set={v => change('conditions', v)} />
        <Text label="Notes" multiline field={record.notes} set={v => change('notes', v)} />
      </>} />
  </>
}
