import { useEffect, useRef, useState } from 'react'
import { photoAccept, validatePhotoFiles, type PropertyPhotoRepository } from '../../repositories/AuditPhotos'
import { Icon } from '../Icon'
import { useEditingDialog } from '../useEditingDialog'

export function usePhotoUrl(image: Blob | null | undefined) {
  const [url, setUrl] = useState('')
  useEffect(() => {
    if (!image) { setUrl(''); return }
    const objectUrl = URL.createObjectURL(image)
    setUrl(objectUrl)
    return () => URL.revokeObjectURL(objectUrl)
  }, [image])
  return url
}

export function JobThumbnail({ image }: { image?: Blob }) {
  const url = usePhotoUrl(image)
  return url ? <img className="audit-job-thumbnail" src={url} alt="" /> : null
}

function PhotoSourceDialog({ hasPhoto, busy, error, onCamera, onLibrary, close }: {
  hasPhoto: boolean; busy: boolean; error: string; onCamera: () => void; onLibrary: () => void; close: () => void
}) {
  const dialog = useEditingDialog(false)
  return <dialog ref={dialog} className="audit-design-modal audit-photo-source" aria-labelledby="audit-property-photo-title"
    onCancel={event => { event.preventDefault(); close() }}>
    <h2 id="audit-property-photo-title">{hasPhoto ? 'Change property photo' : 'Add property photo'}</h2>
    <div className="audit-photo-source-options">
      <button type="button" className="audit-button" disabled={busy} onClick={onCamera}><Icon name="camera" /><span>Take a photo</span></button>
      <button type="button" className="audit-button audit-button-secondary" disabled={busy} onClick={onLibrary}>
        <Icon name="gallery" /><span>Choose from photo library</span></button>
      <button type="button" className="audit-button audit-button-secondary" disabled
        title="Available once the CompanyCam integration is connected"><Icon name="gallery" /><span>CompanyCam project</span></button>
      <small>CompanyCam selection will be available once the integration is connected.</small>
    </div>
    {error && <p role="alert">{error}</p>}
    <div className="audit-photo-source-actions">
      <button type="button" className="audit-button audit-button-secondary" disabled={busy} onClick={close}>Cancel</button></div>
  </dialog>
}

export function PropertyPhoto({ jobId, repository }: { jobId: string; repository?: PropertyPhotoRepository }) {
  const [image, setImage] = useState<Blob | null>(null)
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [loadError, setLoadError] = useState('')
  const camera = useRef<HTMLInputElement>(null)
  const library = useRef<HTMLInputElement>(null)
  const url = usePhotoUrl(image)
  useEffect(() => {
    let current = true
    setImage(null)
    setLoadError('')
    void repository?.getPropertyPhotos([jobId]).then(photos => { if (current) setImage(photos.get(jobId)?.image ?? null) },
      cause => { console.error('Property photo could not be loaded.', cause); if (current) setLoadError('The saved property photo could not be read.') })
    return () => { current = false }
  }, [jobId, repository])
  const choose = async (input: HTMLInputElement, method: 'camera-picker' | 'file-picker') => {
    const file = input.files?.[0]
    input.value = ''
    if (!file || !repository) return
    setBusy(true)
    setError('')
    try {
      validatePhotoFiles([file])
      const bitmap = await createImageBitmap(file).catch(() => { throw new Error(`${file.name}: the image is unreadable on this device.`) })
      bitmap.close()
      await repository.setPropertyPhoto(jobId, file, method)
      const stored = (await repository.getPropertyPhotos([jobId])).get(jobId)
      if (!stored) throw new Error('The photo was saved but could not be read back from this browser\'s storage.')
      setImage(stored.image)
      setOpen(false)
    } catch (cause) {
      console.error('Property photo could not be saved.', cause)
      setError(cause instanceof Error ? cause.message : 'The property photo could not be saved.')
    } finally { setBusy(false) }
  }
  const label = image ? 'Change property photo' : 'Add property photo'
  if (!repository) return <div className="audit-property-image" role="img" aria-label="No property photo">
    <Icon name="home" /><span>No property photo</span></div>
  return <>
    <button type="button" className={`audit-property-image audit-property-image-button${url ? ' has-photo' : ''}`}
      aria-label={label} title={label} onClick={() => { setError(''); setOpen(true) }}>
      {url ? <img src={url} alt="Property" /> : <><Icon name="home" /><span>Add property photo</span></>}
      {url && <span className="audit-property-image-edit"><Icon name="camera" /></span>}
    </button>
    <input ref={camera} type="file" accept={photoAccept} capture="environment" hidden
      onChange={event => { void choose(event.currentTarget, 'camera-picker') }} />
    <input ref={library} type="file" accept={photoAccept} hidden
      onChange={event => { void choose(event.currentTarget, 'file-picker') }} />
    {loadError && <p className="audit-property-image-error" role="alert">{loadError}</p>}
    {open && <PhotoSourceDialog hasPhoto={Boolean(image)} busy={busy} error={error}
      onCamera={() => camera.current?.click()} onLibrary={() => library.current?.click()} close={() => { if (!busy) setOpen(false) }} />}
  </>
}
