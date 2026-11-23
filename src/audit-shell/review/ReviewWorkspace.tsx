import { useMemo, useState } from 'react'
import type { AuditJob } from '../../domain/audit/model'
import type { AuditRepository } from '../../repositories/AuditRepository'
import type { CompletionProfile } from '../../domain/validation/completion'
import { resolveBuildingMeasurements } from '../../measurements/BuildingBridge'
import { resolveArea } from '../../measurements/MeasurementBridge'
import { valueOf } from '../../domain/audit/fields'
import { formatMeasurement } from '../fields/measurementFormatting'
import { AuditProgress, PanelHeading, StatusMarker } from '../DesignSystem'
import { Icon } from '../Icon'
import { useBuildingLayout } from '../building/useBuildingLayout'
import { garageCoverage } from '../envelope/floorFoundationModel'
import { openingCountSummary } from '../envelope/openingSystems'
import { auditSections, workspaceHref } from '../routes'
import type { WorkflowProgress } from '../progress'
import { collectReviewFindings, fieldTitle, sectionFor, type Evaluation, type ReviewFinding } from './presentation'
import { ReportActions } from './ReportActions'
import './review.css'

const filters = { all: 'All', required: 'Required', validation: 'Validation', safety: 'Safety', informational: 'Informational' } as const
type Filter = keyof typeof filters

export function ReviewWorkspace({ job, repository, result, progress, profile, policyLabel, prepare, onSaved, resolve, onResolve, pending }: {
  job: AuditJob; repository: AuditRepository; result: Evaluation | null; progress: WorkflowProgress
  profile: CompletionProfile | null; policyLabel?: string; prepare: () => Promise<void>; onSaved: () => void
  resolve: (finding: ReviewFinding) => string; onResolve: (finding: ReviewFinding) => void; pending: boolean
}) {
  const [filter, setFilter] = useState<Filter>('all')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [confirm, setConfirm] = useState(false)
  const [acknowledged, acknowledge] = useState(false)
  const layout = useBuildingLayout(repository, job.id)
  const map = layout.state.status === 'ready' ? layout.state.map : null
  const measurements = layout.state.status === 'ready' ? layout.state.measurements : null
  const findings = useMemo(() => {
    const items = collectReviewFindings(job, result)
    if (!map) return items
    const { foundation, ...building } = resolveBuildingMeasurements(map, job)
    const area = resolveArea(map.conditionedArea, job.building.conditionedArea, map.source)
    const values = [...Object.entries({ conditionedArea: area, ...building }),
      ...Object.entries(foundation).map(([key, value]) => [`foundation/${key}`, value] as const)]
    for (const [key, value] of values) if (value.discrepancy) items.push({
      id: `layout:${key}`, category: 'informational', module: 'building', path: `/building/${key}`,
      title: `${fieldTitle(key)} differs from Home Layout`, message: value.discrepancy.message,
    })
    const information = (module: ReviewFinding['module'], path: string, title: string, message: string) =>
      items.push({ id: `map:${path}`, category: 'informational', module, path, title, message })
    if (measurements?.auditRevision === job.revision) {
      for (const [key, value] of Object.entries({ ...measurements.attic, 'Knee wall': measurements.kneeWall.surfaceArea })) {
        if (value.discrepancy) information('envelope', `/envelope/ceilings/${key}`, `${key} area differs from Home Layout`, value.discrepancy.message)
      }
    }
    const garage = map.building.values.floorAboveGarageArea
    const coverage = garageCoverage(job.envelope.floors, garage.status === 'valid' && typeof garage.value === 'number' ? garage.value : null)
    if (coverage.assigned > 0 && coverage.difference !== null && Math.abs(coverage.difference) > 0.01) {
      information('envelope', '/envelope/floors', 'Floor area above garage differs',
        `Recorded coverage differs from the mapped conditioned floor overlap by ${formatMeasurement(Math.abs(coverage.difference), 'area')} sq ft.`)
    }
    const windows = openingCountSummary(job.envelope.windows, map.mapReport.totals.totalWindowCount)
    if (job.envelope.windows.length && windows.difference) {
      information('envelope', '/envelope/windows', 'Window count differs', 'The recorded total differs from the mapped window count.')
    }
    for (const [index, test] of job.testing.blowerTests.entries()) {
      const volume = valueOf(test.volume)
      if (volume?.kind === 'exact' && map.conditionedVolume.status === 'valid' && map.conditionedVolume.value > 0 &&
        Math.abs(volume.value - map.conditionedVolume.value) > 0.01) {
        information('testing', `/testing/blowerTests/${encodeURIComponent(test.id)}/volume`,
          `Blower door test ${index + 1} volume differs`, 'The test uses the saved enclosure volume, not the current Home Layout estimate.')
      }
    }
    return items
  }, [job, map, measurements, result])
  const shown = findings.filter(item => filter === 'all' || item.category === filter || item.urgent)
  const complete = job.status === 'complete'
  const submitted = job.status === 'submitted'
  const reopen = job.status === 'complete'
  const manual = !profile && job.review.profileId === null
  const canAct = !saving && !pending && !submitted && !!repository.setLocalCompletion &&
    (reopen || !!result?.canComplete || manual && !findings.some(item => item.category === 'validation' && item.blocking))
  const status = submitted ? 'Submitted externally' : complete ? 'Locally completed' :
    result?.canComplete ? 'Ready for review' : job.status === 'draft' ? 'Draft' : 'In progress'
  const changeStatus = async () => {
    if (!canAct || !repository.setLocalCompletion || manual && !reopen && !acknowledged) return
    setError(null)
    setSaving(true)
    try {
      await prepare()
      await repository.setLocalCompletion(job.id, job.revision, reopen ? 'reopen' : 'complete', profile, acknowledged)
      setConfirm(false)
      acknowledge(false)
      onSaved()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Local completion status could not be saved.')
      onSaved()
    } finally { setSaving(false) }
  }
  return <section className="audit-review" aria-label="Audit review">
    <ReportActions job={job} repository={repository} prepare={prepare} revisions={measurements ? {
      layout: map?.source.layoutRevision ?? null, measurements: measurements.settingsRevision,
    } : undefined} completion={
      <button type="button" className="audit-button audit-button-secondary" disabled={!canAct}
        onClick={() => { setConfirm(true); document.getElementById('audit-completion-confirmation')?.scrollIntoView({ block: 'nearest' }) }}>
        {reopen ? 'Reopen Audit' : 'Complete Audit'}
      </button>
    } />
    <div className="audit-review-card audit-review-overall">
      <div><PanelHeading icon="check" title="Audit readiness"><StatusMarker state={progress.overall.state} compact /></PanelHeading><strong>{status}</strong>
        <p>{policyLabel ?? 'No completion policy is configured for this audit.'}</p>
        {job.review.localCompletion && <p>{job.review.localCompletion.basis === 'manual' ? 'Auditor-confirmed without template verification' : 'Policy-verified local completion'}
          {' · '}{new Date(job.review.localCompletion.at).toLocaleDateString()}</p>}</div>
      <AuditProgress progress={progress.overall} />
    </div>
    <section className="audit-review-card" aria-label="Section completion">
      <h2>Section completion</h2>
      <div className="audit-review-sections">
        {auditSections.filter(section => section.id !== 'review').map(section => {
          const items = findings.filter(item => sectionFor(item.module) === section.id)
          const required = items.filter(item => item.category === 'required').length
          const validation = items.filter(item => item.category === 'validation').length
          const state = progress.sections[section.id]
          return <a key={section.id} className="audit-review-section" href={workspaceHref(job.id, section.id)}>
            <Icon name={section.id} /><span><strong>{section.title}</strong>
              <small>{!result ? 'Requirements not configured' : state.state === 'not_applicable' ? 'No applicable requirements' : `${required} outstanding`}
                {' · '}{validation} validation</small></span>
            <StatusMarker state={state.state} compact />{state.percentage !== null && <strong>{state.percentage}%</strong>}
          </a>
        })}
      </div>
    </section>
    <section className="audit-review-card" aria-label="Review findings">
      <h2>Findings</h2>
      <div className="audit-review-filters" role="group" aria-label="Filter findings">
        {Object.entries(filters).map(([key, label]) =>
          <button key={key} type="button" className={`audit-button${filter === key ? '' : ' audit-button-secondary'}`}
            aria-pressed={filter === key} onClick={() => setFilter(key as Filter)}>
            {label} ({key === 'all' ? findings.length : findings.filter(item => item.category === key).length})
          </button>)}
      </div>
      {layout.state.status === 'error' && <p role="status">Home Layout discrepancies could not be checked.</p>}
      {shown.length ? <ul className="audit-review-findings">{shown.map(item =>
        <li key={`${item.category}:${item.id}`} data-category={item.category} data-urgent={item.urgent || undefined} data-blocking={item.blocking || undefined}>
          <a href={resolve(item)} onClick={event => {
            if (!event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) onResolve(item)
          }}><Icon name={item.urgent || item.blocking && item.category === 'validation' ? 'attention' : 'next'} />
            <span><small>{item.urgent ? 'Urgent safety' : filters[item.category]}{item.blocking ? ' · Blocks completion' : ''}</small>
              <strong>{item.title}</strong><span>{item.message}</span></span><Icon name="next" /></a>
        </li>)}</ul> : <p>No findings in this view.</p>}
    </section>
    <section className="audit-review-card" aria-label="Supporting evidence">
      <h2>Supporting evidence</h2>
      <p>{result?.units.some(unit => unit.kind === 'evidence')
        ? 'This policy includes evidence requirements. Review them under Required findings.'
        : 'No evidence requirements are configured for this audit.'} Use Select report photos to include assigned photos.</p>
    </section>
    <section className="audit-review-card" id="audit-completion-confirmation" aria-label="Completion actions">
      <h2>Local completion</h2>
      <p>Local completion does not submit an audit externally.</p>
      {error && <p role="alert">{error}</p>}
      {confirm && <p role="status">{reopen ? 'Reopen this audit for further review?' : 'Confirm that this audit is ready to complete locally.'}</p>}
      {confirm && manual && !reopen && <label><input type="checkbox" checked={acknowledged} onChange={event => acknowledge(event.currentTarget.checked)} />
        {' '}I confirm this audit locally without template-based requirement or program compliance verification.</label>}
      <div className="audit-review-filters">
        <button type="button" className="audit-button" disabled={!canAct || confirm && manual && !reopen && !acknowledged}
          onClick={() => confirm ? void changeStatus() : setConfirm(true)}>
          {saving ? 'Saving…' : `${confirm ? 'Confirm: ' : ''}${reopen ? 'Reopen audit' : 'Complete audit'}`}
        </button>
        {confirm && !saving && <button type="button" className="audit-button audit-button-secondary" onClick={() => { setConfirm(false); acknowledge(false) }}>Cancel</button>}
      </div>
    </section>
  </section>
}
