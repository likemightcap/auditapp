import { useRef, useState } from 'react'
import type { AtticSession, AtticSnapshot } from '../envelope/AtticSession'
import { SubsectionNavigation } from '../SubsectionNavigation'
import { PanelHeading } from '../DesignSystem'
import { useSubsectionPreference } from '../useSubsectionPreference'
import { SafetyWorkspace } from './SafetyWorkspace'
import { BlowerWorkspace } from './BlowerWorkspace'
import { CombustionWorkspace } from './CombustionWorkspace'
import { DuctWorkspace } from './DuctWorkspace'
import { VentilationWorkspace } from './VentilationWorkspace'
import './diagnostics.css'

const subsections = [
  { id: 'safety', navLabel: 'Health & Safety', icon: 'shield' },
  { id: 'blower', navLabel: 'Blower Door', icon: 'fan' },
  { id: 'caz', navLabel: 'Combustion & CAZ', icon: 'flame' },
  { id: 'duct', navLabel: 'Duct Testing', icon: 'duct' },
  { id: 'ventilation', navLabel: 'Ventilation', icon: 'airflow' },
] as const
type Subsection = typeof subsections[number]['id']
const panelId = 'audit-diagnostics-panel'
export function DiagnosticsInformation({ session, snapshot }: { session: AtticSession; snapshot: AtticSnapshot }) {
  const preference = useSubsectionPreference<Subsection>(session.id, 'testing', subsections, 'safety')
  const body = useRef<HTMLDivElement>(null)
  const [actionError, setActionError] = useState('')
  const [confirmDiscard, setConfirmDiscard] = useState(false)
  const selected = subsections.find(item => item.id === preference.selected) ?? subsections[0]
  const job = snapshot.draft
  const save = async () => {
    setActionError('')
    try {
      if (snapshot.review) session.applyReviewed()
      else if (snapshot.error) await session.retry()
      else await session.flush()
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'Diagnostics were not saved.')
    }
  }
  return <section className="audit-job-information audit-contextual-workspace audit-diagnostics-workspace">
    <SubsectionNavigation items={subsections} selected={selected.id} panelId={panelId} label="Testing & Safety subsections"
      onSelect={id => { preference.select(id); body.current?.scrollTo({ top: 0, behavior: 'instant' }) }} />
    <div ref={body} id={panelId} className="audit-info-body" role="tabpanel" aria-labelledby={`${panelId}-tab-${selected.id}`} tabIndex={0}>
      <PanelHeading title={selected.navLabel} icon={selected.icon} subsection={selected.id} />
      {(actionError || Boolean(snapshot.error) || Boolean(snapshot.readError)) && <p role="alert" className="audit-save-error">{actionError ||
        (snapshot.error ? 'Changes could not be saved. Your draft remains in this tab.' : 'Diagnostics could not be loaded or refreshed.')}</p>}
      {snapshot.review && <div className="audit-diagnostic-card">
        <p role="status">A newer record was found. Applying this draft is only available if diagnostics were not also changed in that record.</p>
        {!confirmDiscard ? <button type="button" className="audit-button audit-button-secondary" onClick={() => setConfirmDiscard(true)}>
          Discard local draft...</button> : <>
          <p role="alert">Discard the unsaved local changes and load the latest saved audit? Copy any details you want to keep before proceeding.</p>
          <button type="button" className="audit-button audit-button-secondary" onClick={() => setConfirmDiscard(false)}>Keep draft</button>{' '}
          <button type="button" className="audit-button audit-button-secondary" disabled={snapshot.saving} onClick={() => {
            setActionError('')
            setConfirmDiscard(false)
            void session.discardReviewedDraft().catch(error => setActionError(error instanceof Error ? error.message : 'The latest record could not be loaded.'))
          }}>Discard draft and reload</button>
        </>}
      </div>}
      {!job && snapshot.status === 'loading' && <p role="status">Loading diagnostics...</p>}
      {job && selected.id === 'safety' && <SafetyWorkspace session={session} job={job} />}
      {job && selected.id === 'blower' && <BlowerWorkspace session={session} job={job} map={snapshot.map} />}
      {job && selected.id === 'caz' && <CombustionWorkspace session={session} job={job} />}
      {job && selected.id === 'duct' && <DuctWorkspace session={session} job={job} />}
      {job && selected.id === 'ventilation' && <VentilationWorkspace session={session} job={job} map={snapshot.map} />}
    </div>
    <div className="audit-info-savebar" data-save-state={snapshot.saving ? 'saving' : snapshot.error ? 'error' : snapshot.dirty ? 'dirty' : 'loaded'}>
      {(snapshot.saving || snapshot.dirty) && <span role="status">{snapshot.saving ? 'Saving locally...' : 'Unsaved changes'}</span>}
      <button type="button" className="audit-button" disabled={snapshot.saving} onClick={() =>
        !job || (snapshot.readError && !snapshot.error) ? void session.load() : void save()}>{snapshot.review ? 'Apply draft' : snapshot.error ? 'Retry save' :
          snapshot.readError ? 'Retry load' : 'Save now'}</button>
    </div>
  </section>
}
