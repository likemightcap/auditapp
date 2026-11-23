import { useCallback, useEffect, useRef, useState, type MutableRefObject, type ReactNode } from 'react'
import type { AttachmentSection, AuditJob } from '../../domain/audit/model'
import { valueOf } from '../../domain/audit/fields'
import { ownershipFor, parseFieldOwnership, presentField, type FieldOwnershipResolver } from '../../domain/audit/fieldOwnership'
import type { AuditRepository } from '../../repositories/AuditRepository'
import { ModalHeading } from '../DesignSystem'
import { useEditingDialog } from '../useEditingDialog'
import { AttachmentContext } from './AttachmentContext'
import { applyNoteEdits, noteBindings, type NoteEdit, type NoteGroup } from './noteBindings'
import { usePhotoWorkspace, type PhotoAction } from './PhotoWorkspace'
import type { AuditPhotoRepository } from '../../repositories/AuditPhotos'
import './attachments.css'

function NoteDialog({ title, children, close }: { title: string; children: ReactNode; close: () => void }) {
  const dialog = useEditingDialog()
  return <dialog ref={dialog} className="audit-attic-modal audit-design-modal audit-notes-modal" aria-labelledby="audit-notes-title"
    onCancel={event => { event.preventDefault(); close() }}>
    <header className="audit-attic-modal-header"><ModalHeading title={title} id="audit-notes-title" icon="notebook" subtitle="Audit notes by subsection" /></header>
    <div className="audit-attic-modal-body">{children}</div>
    <footer className="audit-attic-modal-footer"><button type="button" className="audit-button" onClick={close}>Close</button></footer>
  </dialog>
}

function restore(key: string): NoteEdit[] {
  const raw = localStorage.getItem(key)
  if (!raw) return []
  const data: unknown = JSON.parse(raw)
  if (!Array.isArray(data) || !data.every(item => item && typeof item.key === 'string' &&
      typeof item.text === 'string' && typeof item.original?.state === 'string')) throw new Error('Stored notes draft is unreadable.')
  return data
}

export function NotesWorkspace({ job, section, title, repository, prepare, onSaved, resolveOwnership, flushRef, children,
  open, setOpen, photoRepository, photoLaunch, notePending }: {
  job: AuditJob; section: AttachmentSection; title: string; repository: AuditRepository
  prepare: () => Promise<void>; onSaved: () => void; resolveOwnership?: FieldOwnershipResolver
  flushRef: MutableRefObject<(() => Promise<void>) | null>; children: ReactNode
  open: boolean; setOpen: (open: boolean) => void
  photoRepository?: AuditPhotoRepository
  photoLaunch: MutableRefObject<((action: PhotoAction) => void) | null>
  notePending: MutableRefObject<boolean>
}) {
  const panelKey = `audit-app.attachment-panel.v1.${encodeURIComponent(job.id)}.${section}`
  const [selected, setSelected] = useState<'notes' | 'photos' | null>(() => {
    try {
      const saved = localStorage.getItem(panelKey)
      return saved === 'notes' || saved === 'photos' && photoRepository ? saved : null
    } catch { return null }
  })
  const select = (id: 'notes' | 'photos' | null) => {
    setSelected(id)
    try {
      if (id) localStorage.setItem(panelKey, id)
      else localStorage.removeItem(panelKey)
    } catch (cause) { console.warn('Could not remember attachment subsection.', cause) }
  }
  const [tabs, setTabs] = useState<readonly NoteGroup[]>([])
  const [active, setActive] = useState('')
  const [floorGroups, floors] = useState<readonly NoteGroup[]>([])
  const [recent, setRecent] = useState<AuditJob | null>(null)
  const current = recent && recent.revision > job.revision ? recent : job
  const groups = [...tabs, ...floorGroups]
  const storageKey = `audit-app.note-draft.v1.${encodeURIComponent(job.id)}.${section}`
  const [state, setState] = useState(() => {
    try { return { edits: restore(storageKey), error: '', recoveryAvailable: true } }
    catch (cause) { return { edits: [], error: cause instanceof Error ? cause.message : 'Could not read note draft.', recoveryAvailable: false } }
  })
  const [recentStatus, status] = useState('')
  const [saving, setSaving] = useState(false)
  const pending = useRef(state.edits)
  const inFlight = useRef<Promise<void> | null>(null)
  useEffect(() => {
    notePending.current = pending.current.length > 0
    return () => { notePending.current = false }
  }, [notePending])
  const update = (edits: NoteEdit[], error = '') => {
    pending.current = edits
    notePending.current = edits.length > 0
    let recoveryAvailable = true
    try {
      if (edits.length) localStorage.setItem(storageKey, JSON.stringify(edits))
      else localStorage.removeItem(storageKey)
    } catch { recoveryAvailable = false }
    setState({ edits, error, recoveryAvailable })
  }
  const flush = async () => {
    if (inFlight.current) await inFlight.current
    if (!pending.current.length) return
    const edits = pending.current
    const persisted = (async () => {
      setSaving(true)
      try {
        await prepare()
        const latest = await repository.get(job.id)
        if (!latest) throw new Error('The audit no longer exists.')
        const ownership = parseFieldOwnership(resolveOwnership ? resolveOwnership(latest) : null, latest)
        applyNoteEdits(latest, section, groups, edits,
          path => presentField({ state: 'unanswered' }, ownershipFor(ownership, path)).editable)
        const saved = await repository.save(latest)
        setRecent(saved)
        const bindings = noteBindings(saved, section, groups)
        update(pending.current.filter(edit => !edits.includes(edit)).map(edit => edits.some(old => old.key === edit.key)
          ? { ...edit, original: bindings.find(item => item.key === edit.key)?.read ?? edit.original } : edit))
        status('Notes saved')
        onSaved()
      } catch (cause) {
        const error = cause instanceof Error ? cause.message : 'Notes could not be saved.'
        setState(previous => ({ ...previous, error }))
        const latest = await repository.get(job.id).catch(() => null)
        if (latest) setRecent(latest)
        throw cause
      } finally { setSaving(false) }
    })()
    inFlight.current = persisted
    try { await persisted } finally { if (inFlight.current === persisted) inFlight.current = null }
  }
  const liveFlush = useRef(flush)
  useEffect(() => { liveFlush.current = flush })
  useEffect(() => {
    const save = async () => { while (pending.current.length) await liveFlush.current() }
    flushRef.current = save
    return () => { if (flushRef.current === save) flushRef.current = null }
  }, [flushRef])
  useEffect(() => {
    if (!state.edits.length || state.error || !tabs.length) return
    const timer = setTimeout(() => { void liveFlush.current().catch(() => {}) }, 450)
    return () => clearTimeout(timer)
  }, [state.edits, state.error, tabs])
  const register = useCallback((items: readonly NoteGroup[], activeId: string) => {
    setTabs(items)
    setActive(activeId)
  }, [])
  const bindings = noteBindings(current, section, groups)
  const photo = usePhotoWorkspace({ repository: photoRepository, scope: { jobId: job.id, section },
    active, groups, bindings, launchRef: photoLaunch, showGallery: () => select('photos') })
  const ownership = parseFieldOwnership(resolveOwnership ? resolveOwnership(current) : null, current)
  const feedback = <>
    <p role="status">{saving ? 'Saving notes...' : state.edits.length ? 'Notes have unsaved edits' : recentStatus || 'Notes autosave on this device.'}</p>
    {!state.recoveryAvailable && <p role="alert">Draft recovery storage is unavailable. Keep this page open until the notes save.</p>}
    {state.error && <div role="alert">{state.error} {state.edits.length > 0 &&
      <button type="button" className="audit-button audit-button-secondary" onClick={() => { void flush().catch(() => {}) }}>Retry save</button>}</div>}
    {state.edits.filter(edit => !bindings.some(item => item.key === edit.key)).map(edit =>
      <div key={edit.key}><label>Recovered note from an unavailable owner<textarea readOnly value={edit.text} /></label>
        <button type="button" className="audit-button audit-button-secondary" onClick={() => update(pending.current.filter(old => old !== edit))}>Discard this draft</button>
      </div>)}
  </>
  const notes = (prefix: string) => <div className="audit-notes-content">{feedback}
    {[...groups, ...(section === 'job' ? [{ id: 'legacy', navLabel: 'Existing job notes' }] : [])].map(group => {
      const fields = bindings.filter(item => item.subsection === group.id)
      if (!fields.length) return null
      return <details key={group.id} open={group.id === active || group.id === 'legacy' || undefined}>
        <summary>{group.navLabel} <small>{fields.filter(item => Boolean(valueOf(item.read) || pending.current.find(edit => edit.key === item.key)?.text)).length} with notes</small></summary>
        {fields.map(item => {
          const edit = state.edits.find(candidate => candidate.key === item.key)
          const readOnly = item.path ? !presentField(item.read, ownershipFor(ownership, item.path)).editable : false
          const changed = edit && JSON.stringify(edit.original) !== JSON.stringify(item.read)
          const id = `${prefix}-${item.key}`
          return <div key={item.key} className="audit-note-field">
            <label htmlFor={id}>{item.label}</label>
            <textarea id={id} rows={3} value={edit?.text ?? valueOf(item.read) ?? ''} readOnly={readOnly}
              onChange={event => update([...pending.current.filter(old => old.key !== item.key),
                { key: item.key, original: edit?.original ?? item.read, text: event.currentTarget.value }])} />
            {changed && state.error && <p>Current saved text: {valueOf(item.read) ?? '(empty)'}
              <button type="button" className="audit-button audit-button-secondary" disabled={readOnly}
                onClick={() => update(pending.current.map(old => old.key === item.key ? { ...old, original: item.read } : old))}>Use my draft</button>
              <button type="button" className="audit-button audit-button-secondary"
                onClick={() => update(pending.current.filter(old => old.key !== item.key))}>Keep saved text</button></p>}
          </div>
        })}
      </details>
    })}
  </div>
  return <AttachmentContext.Provider value={{ groups: register, floors, selected, select, photos: Boolean(photoRepository),
    renderPanel: id => id === 'notes' ? notes('panel-note') : photo.gallery }}>
    {children}
    {photo.controls}
    {open && <NoteDialog title={`${title} Notes`} close={() => {
      void (async () => { try { await flushRef.current?.(); setOpen(false) } catch { /* Keep the draft and dialog open. */ } })()
    }}>{notes('modal-note')}</NoteDialog>}
  </AttachmentContext.Provider>
}
