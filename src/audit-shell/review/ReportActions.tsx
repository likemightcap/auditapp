import { useEffect, useState, type ReactNode } from 'react'
import type { AuditJob } from '../../domain/audit/model'
import type { AuditRepository } from '../../repositories/AuditRepository'
import type { LocalPhoto } from '../../repositories/AuditPhotos'
import { auditSections } from '../routes'
import { ModalHeading } from '../DesignSystem'
import { useEditingDialog } from '../useEditingDialog'
import type { ReportArtifact } from './reportArtifact'

function useBlobUrl(blob?: Blob) {
  const [url, setUrl] = useState('')
  useEffect(() => {
    if (!blob) return
    const value = URL.createObjectURL(blob)
    setUrl(value)
    return () => URL.revokeObjectURL(value)
  }, [blob])
  return url
}

function Thumbnail({ photo }: { photo: LocalPhoto }) {
  const url = useBlobUrl(photo.image)
  return url && <img src={url} alt="" loading="lazy" />
}

function downloadReport(artifact: ReportArtifact) {
  const url = URL.createObjectURL(artifact.file)
  const link = document.createElement('a')
  link.href = url
  link.download = artifact.filename
  document.body.append(link)
  try {
    link.click()
  } finally {
    link.remove()
    // Let the browser resolve the download before releasing its URL.
    window.setTimeout(() => URL.revokeObjectURL(url), 30_000)
  }
}

function ReportPreview({ artifact, close }: { artifact: ReportArtifact; close: () => void }) {
  const dialog = useEditingDialog(false)
  const url = useBlobUrl(artifact.file)
  return <dialog ref={dialog} className="audit-attic-modal audit-design-modal audit-report-modal" aria-labelledby="report-preview-title"
    onCancel={event => { event.preventDefault(); close() }}>
    <header className="audit-attic-modal-header"><ModalHeading id="report-preview-title" icon="review" title="Report preview"
      subtitle="Generated PDF • contains private audit information" /></header>
    {url && <iframe title="Generated Home Audit PDF" src={url} />}
    <footer className="audit-attic-modal-footer">
      {url && <a className="audit-button audit-button-secondary" href={url} target="_blank" rel="noreferrer">Open PDF</a>}
      {url && <a className="audit-button" href={url} download={artifact.filename}>Download PDF</a>}
      <button type="button" className="audit-button audit-button-secondary" onClick={close}>Close</button>
    </footer>
  </dialog>
}

export function ReportActions({ job, repository, prepare, completion, revisions }: {
  job: AuditJob; repository: AuditRepository; prepare: () => Promise<void>; completion: ReactNode
  revisions?: { layout: number | null; measurements: number | null }
}) {
  const [available, setAvailable] = useState<LocalPhoto[] | null>(null)
  const [selecting, selectPhotos] = useState(false)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [mode, setMode] = useState<'preview' | 'save' | 'photos' | null>(null)
  const [error, setError] = useState('')
  const [artifact, setArtifact] = useState<ReportArtifact | null>(null)
  const [show, setShow] = useState(false)
  const run = async (action: NonNullable<typeof mode>) => {
    if (mode || !repository.getReportSource) return
    setMode(action)
    setError('')
    try {
      if (action !== 'photos') await prepare()
      const source = await repository.getReportSource(job.id)
      setAvailable(source.photos)
      const ids = new Set(source.photos.map(photo => photo.assignment.id))
      if (action === 'photos') setSelected(previous => new Set([...previous].filter(id => ids.has(id))))
      if (action === 'photos') { selectPhotos(true); return }
      const { generateReport } = await import('./reportArtifact')
      const output = await generateReport(source, selected)
      setArtifact(output)
      if (action === 'preview') setShow(true)
      else downloadReport(output)
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'The report could not be prepared.') }
    finally { setMode(null) }
  }
  const earlier = artifact && (artifact.manifest.auditRevision !== job.revision || revisions &&
    (artifact.manifest.layoutRevision !== revisions.layout || artifact.manifest.measurementRevision !== revisions.measurements))
  const changedSelection = artifact && (artifact.manifest.photos.length !== selected.size ||
    artifact.manifest.photos.some(photo => !selected.has(photo.assignmentId)))
  return <section className="audit-review-card" aria-label="Report and completion actions">
    <h2>Audit report</h2>
    <div className="audit-review-filters">
      <button className="audit-button" type="button" disabled={!!mode || !repository.getReportSource} onClick={() => void run('preview')}>Preview Report</button>
      <button className="audit-button audit-button-secondary" type="button" disabled={!!mode || !repository.getReportSource} onClick={() => void run('save')}>Save Report</button>
      {completion}
      <button className="audit-button audit-button-secondary" type="button" disabled title="No connected platforms are available">Submit to Connected Platforms</button>
    </div>
    <p>Reports contain private audit information. Completing an audit stays local. ServiceTitan and Snugg Pro submission are not connected.</p>
    <button className="audit-button audit-button-secondary" type="button" disabled={!!mode || !repository.getReportSource}
      onClick={() => selecting ? selectPhotos(false) : void run('photos')}>{selecting ? 'Hide photo selection' : 'Select report photos'} ({selected.size})</button>
    {mode && <p role="status">{mode === 'photos' ? 'Reading assigned photos…' : 'Preparing the PDF from saved audit information…'}</p>}
    {error && <p role="alert">{error}</p>}
    {artifact && <p role="status">{earlier ? 'The previous report was generated from an earlier audit version.' :
      changedSelection ? 'The previous report used a different photo selection.' :
        'PDF generated from a saved snapshot. Preview and Save generate a fresh version.'}</p>}
    {selecting && available && (available.length ? auditSections.map(section => {
      const photos = available.filter(item => item.assignment.section === section.id)
      return photos.length > 0 && <fieldset className="audit-report-photo-list" key={section.id} disabled={!!mode}>
        <legend>{section.title}</legend>
        {photos.map(photo => <label key={photo.assignment.id}><Thumbnail photo={photo} />
          <input type="checkbox" checked={selected.has(photo.assignment.id)} onChange={event => {
            const next = new Set(selected)
            if (event.currentTarget.checked) next.add(photo.assignment.id)
            else next.delete(photo.assignment.id)
            setSelected(next)
          }} />{photo.asset.filename}</label>)}
      </fieldset>
    }) : <p>No photos are assigned to this audit.</p>)}
    {show && artifact && <ReportPreview artifact={artifact} close={() => setShow(false)} />}
  </section>
}
