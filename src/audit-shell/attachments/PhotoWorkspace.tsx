import { useEffect, useRef, useState, type RefObject } from 'react'
import type { AuditPhotoRepository, LocalPhoto, PhotoScope } from '../../repositories/AuditPhotos'
import { photoAccept, validatePhotoFiles } from '../../repositories/AuditPhotos'
import { ModalHeading } from '../DesignSystem'
import { useEditingDialog } from '../useEditingDialog'
import type { NoteGroup, NoteBinding } from './noteBindings'

export type PhotoAction = 'camera-picker' | 'file-picker'

// oxlint-disable-next-line react/only-export-components -- private rendering helper used by the workspace hook
function PhotoImage({ image, alt }: { image: Blob; alt: string }) {
  const [url, setUrl] = useState('')
  useEffect(() => {
    const objectUrl = URL.createObjectURL(image)
    setUrl(objectUrl)
    return () => URL.revokeObjectURL(objectUrl)
  }, [image])
  return url ? <img src={url} alt={alt} loading="lazy" /> : null
}

// oxlint-disable-next-line react/only-export-components -- private rendering helper used by the workspace hook
function PhotoDialog({ title, close, children }: { title: string; close: () => void; children: React.ReactNode }) {
  const dialog = useEditingDialog()
  return <dialog ref={dialog} className="audit-attic-modal audit-design-modal audit-photo-modal"
    aria-labelledby="audit-photo-dialog-title" onCancel={event => { event.preventDefault(); close() }}>
    <header className="audit-attic-modal-header"><ModalHeading id="audit-photo-dialog-title" icon="gallery"
      title={title} subtitle="Stored on this device only. Not cloud-backed." /></header>
    {children}
  </dialog>
}

export function usePhotoWorkspace({ repository, scope, active, groups, bindings, launchRef, showGallery }: {
  repository?: AuditPhotoRepository; scope: PhotoScope; active: string; groups: readonly NoteGroup[];
  bindings: readonly NoteBinding[]; launchRef: RefObject<((action: PhotoAction) => void) | null>; showGallery: () => void
}) {
  const camera = useRef<HTMLInputElement>(null)
  const picker = useRef<HTMLInputElement>(null)
  const initial = useRef('')
  const [draft, setDraft] = useState<{ files: File[]; method: PhotoAction } | null>(null)
  const [subsectionId, setSubsection] = useState('')
  const [recordId, setRecord] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [photos, setPhotos] = useState<LocalPhoto[] | null>(null)
  const [loadError, setLoadError] = useState('')
  const [version, refresh] = useState(0)
  const [view, setView] = useState<LocalPhoto | null>(null)
  const { jobId, section } = scope
  useEffect(() => {
    if (!repository) return
    const launch = (action: PhotoAction) => {
      initial.current = groups.some(group => group.id === active) ? active : ''
      const input = action === 'camera-picker' ? camera : picker
      input.current?.click()
    }
    launchRef.current = launch
    return () => { if (launchRef.current === launch) launchRef.current = null }
  }, [active, groups, launchRef, repository])
  useEffect(() => {
    if (!repository) return
    let current = true
    void repository.listPhotos({ jobId, section }).then(items => { if (current) setPhotos(items) },
      () => { if (current) setLoadError('Could not load photos stored on this device.') })
    return () => { current = false }
  }, [jobId, section, repository, version])
  const readFiles = (input: HTMLInputElement, method: PhotoAction) => {
    const files = Array.from(input.files ?? [])
    input.value = ''
    if (!files.length) return
    setError('')
    setSubsection(initial.current)
    setRecord('')
    try { validatePhotoFiles(files); setDraft({ files, method }) }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'These files could not be selected.'); showGallery() }
  }
  const save = async () => {
    if (!draft || !repository || busy) return
    setBusy(true)
    setError('')
    try {
      for (const file of draft.files) {
        const bitmap = await createImageBitmap(file).catch(() => { throw new Error(`${file.name}: the image is unreadable on this device.`) })
        bitmap.close()
      }
      await repository.importPhotos({ ...scope, subsectionId: subsectionId || undefined, recordId: recordId || undefined }, draft.files, draft.method)
      setDraft(null)
      setLoadError('')
      refresh(value => value + 1)
      showGallery()
    } catch (cause) {
      setError(`${cause instanceof Error ? cause.message : 'Could not save photos.'} No photos were added. Check available device storage and retry.`)
    } finally { setBusy(false) }
  }
  const unassign = async () => {
    if (!view || !repository || busy) return
    setBusy(true)
    setError('')
    try {
      await repository.unassignPhoto(scope, view.assignment.id)
      setPhotos(items => items?.filter(item => item.assignment.id !== view.assignment.id) ?? null)
      setView(null)
    } catch {
      setError('Could not unassign this photo. It remains assigned; retry the action.')
    } finally { setBusy(false) }
  }
  const records = [...new Map(bindings.filter(item => item.recordId).map(item => [item.recordId, item])).values()]
  const association = (photo: LocalPhoto) => [
    groups.find(group => group.id === photo.assignment.subsectionId)?.navLabel,
    records.find(record => record.recordId === photo.assignment.recordId)?.label,
  ].filter(Boolean).join(' / ')
  const gallery = <div className="audit-photo-gallery">
    <p>Photos are saved on this device only. If Take Photos opens a file picker, this browser does not offer camera capture here.</p>
    {error && !draft && !view && <p role="alert">{error}</p>}
    {loadError ? <p role="alert">{loadError} <button type="button" className="audit-button audit-button-secondary"
      onClick={() => { setLoadError(''); setPhotos(null); refresh(value => value + 1) }}>Retry loading</button></p> :
      photos === null ? <p role="status">Loading photos...</p> :
        photos.length === 0 ? <p role="status">No photos assigned to this section.</p> :
          <div className="audit-photo-grid">{photos.map(photo =>
            <button type="button" className="audit-photo-tile" key={photo.assignment.id} onClick={() => { setError(''); setView(photo) }}>
              <PhotoImage image={photo.image} alt="" /><strong>{photo.asset.filename}</strong><small>Local device</small>
              {association(photo) && <small>{association(photo)}</small>}
            </button>)}</div>}
  </div>
  const controls = repository && <>
    <input ref={camera} type="file" accept={photoAccept} capture="environment" hidden onChange={event => readFiles(event.currentTarget, 'camera-picker')} />
    <input ref={picker} type="file" accept={photoAccept} multiple hidden onChange={event => readFiles(event.currentTarget, 'file-picker')} />
    {draft && <PhotoDialog title="Confirm photos" close={() => { if (!busy) setDraft(null) }}>
      <div className="audit-attic-modal-body">
        {error && <p role="alert">{error}</p>}
        <label>Subsection (optional)<select disabled={busy} value={subsectionId} onChange={event => { setSubsection(event.currentTarget.value); setRecord('') }}>
          <option value="">Section only</option>
          {groups.map(group => <option key={group.id} value={group.id}>{group.navLabel}</option>)}
        </select></label>
        {records.some(item => item.subsection === subsectionId) && <label>Assessment record (optional)
          <select disabled={busy} value={recordId} onChange={event => setRecord(event.currentTarget.value)}>
            <option value="">None</option>
            {records.filter(item => item.subsection === subsectionId).map(item => <option key={item.recordId} value={item.recordId}>{item.label}</option>)}
          </select>
        </label>}
        <div className="audit-photo-grid">{draft.files.map((file, index) =>
          <div className="audit-photo-tile" key={index}><PhotoImage image={file} alt="" /><strong>{file.name}</strong></div>)}</div>
      </div>
      <footer className="audit-attic-modal-footer"><button type="button" className="audit-button audit-button-secondary" disabled={busy}
        onClick={() => { setError(''); setDraft(null) }}>Cancel</button>
        <button type="button" className="audit-button" disabled={busy} onClick={() => { void save() }}>{busy ? 'Saving photos...' : 'Save photos'}</button></footer>
    </PhotoDialog>}
    {view && <PhotoDialog title={view.asset.filename} close={() => { if (!busy) setView(null) }}>
      <div className="audit-attic-modal-body audit-photo-full"><PhotoImage image={view.image} alt={view.asset.filename} />
        <p>{association(view) || 'Assigned to this section'} · Added {new Date(view.asset.addedAt).toLocaleDateString()}</p>
        <p>Unassign removes this audit association, not the original image on your device.</p>
        {error && <p role="alert">{error}</p>}
      </div>
      <footer className="audit-attic-modal-footer">
        <button type="button" className="audit-button audit-button-secondary" disabled={busy} onClick={() => { void unassign() }}>Unassign photo</button>
        <button type="button" className="audit-button" disabled={busy} onClick={() => setView(null)}>Close</button>
      </footer>
    </PhotoDialog>}
  </>
  return { gallery, controls }
}
