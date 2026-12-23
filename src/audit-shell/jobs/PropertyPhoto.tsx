import { useEffect, useRef, useState } from 'react'
import { validatePhotoFiles, type PropertyPhotoRepository } from '../../repositories/AuditPhotos'
import { Icon } from '../Icon'
import { useEditingDialog } from '../useEditingDialog'

const photoChanged = 'audit-property-photo-changed'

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
    const load = () => {
      setLoadError('')
      void repository?.getPropertyPhotos([jobId]).then(photos => { if (current) setImage(photos.get(jobId)?.image ?? null) },
        cause => { console.error('Property photo could not be loaded.', cause); if (current) setLoadError('The saved property photo could not be read.') })
    }
    // The header and the customer card show the same photo; either one can change it.
    const changed = (event: Event) => { if ((event as CustomEvent<string>).detail === jobId) load() }
    setImage(null)
    load()
    window.addEventListener(photoChanged, changed)
    return () => { current = false; window.removeEventListener(photoChanged, changed) }
  }, [jobId, repository])
  const choose = async (input: HTMLInputElement, method: 'camera-picker' | 'file-picker') => {
    const picked = input.files?.[0]
    if (!picked || !repository) { input.value = ''; return }
    setBusy(true)
    setError('')
    try {
      // iOS photo-library files are materialized lazily, so read the bytes before resetting the input.
      const bytes = await picked.arrayBuffer()
      input.value = ''
      const bitmap = await createImageBitmap(new Blob([bytes], { type: picked.type })).catch(() => {
        throw new Error('This image could not be read on this device. Try a JPEG or PNG photo.')
      })
      // Re-encoding normalizes HEIC and orientation and keeps the stored photo small.
      const scale = Math.min(1, 2400 / Math.max(bitmap.width, bitmap.height))
      const canvas = document.createElement('canvas')
      canvas.width = Math.max(1, Math.round(bitmap.width * scale))
      canvas.height = Math.max(1, Math.round(bitmap.height * scale))
      canvas.getContext('2d')?.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
      bitmap.close()
      const jpeg = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.88))
      if (!jpeg) throw new Error('This image could not be converted. Try a different photo.')
      const file = new File([jpeg], `${picked.name.replace(/\.[^.]*$/, '') || 'property'}.jpg`, { type: 'image/jpeg' })
      validatePhotoFiles([file])
      await repository.setPropertyPhoto(jobId, file, method)
      const stored = (await repository.getPropertyPhotos([jobId])).get(jobId)
      if (!stored) throw new Error('The photo was saved but could not be read back from this browser\'s storage.')
      setImage(stored.image)
      window.dispatchEvent(new CustomEvent(photoChanged, { detail: jobId }))
      setOpen(false)
    } catch (cause) {
      input.value = ''
      console.error('Property photo could not be saved.', cause)
      setError(cause instanceof Error ? cause.message : 'The property photo could not be saved.')
    } finally { setBusy(false) }
  }
  const label = image ? 'Change property photo' : 'Add property photo'
  if (!repository) return <div className="audit-property-image" role="img" aria-label="No property photo">
    <Icon name="home" /><span>No photo</span></div>
  return <>
    <button type="button" className={`audit-property-image audit-property-image-button${url ? ' has-photo' : ''}`}
      aria-label={label} title={label} onClick={() => { setError(''); setOpen(true) }}>
      {url ? <img src={url} alt="Property" /> : <><Icon name="home" /><span>Add photo</span></>}
      {url && <span className="audit-property-image-edit"><Icon name="camera" /></span>}
    </button>
    <input ref={camera} type="file" accept="image/*" capture="environment" hidden
      onChange={event => { void choose(event.currentTarget, 'camera-picker') }} />
    <input ref={library} type="file" accept="image/*" hidden
      onChange={event => { void choose(event.currentTarget, 'file-picker') }} />
    {loadError && <p className="audit-property-image-error" role="alert">{loadError}</p>}
    {open && <PhotoSourceDialog hasPhoto={Boolean(image)} busy={busy} error={error}
      onCamera={() => camera.current?.click()} onLibrary={() => library.current?.click()} close={() => { if (!busy) setOpen(false) }} />}
  </>
}
