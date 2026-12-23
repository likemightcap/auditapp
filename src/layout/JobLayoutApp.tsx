import { useEffect, useRef, useState } from 'react'
import App from '../App'
import { IndexedDbAuditRepository } from '../repositories/IndexedDbAuditRepository'
import { createInitialEditorState, editorReducer } from '../state/editorReducer'
import type { Project } from '../types'
import { LayoutSession } from './LayoutSession'
import { jobLayoutLabel, parseLayoutReturn, RETURN_KEY, returnHref, type EnvelopeTarget } from './navigation'

export function JobLayoutApp({ jobId }: { jobId: string | null }) {
  const [loaded, setLoaded] = useState<{ session: LayoutSession; project: Project } | null>(null)
  const [error, setError] = useState<unknown>(null)
  const [navigationError, setNavigationError] = useState<string | null>(null)
  const leaving = useRef(false)
  const initialHash = useRef(window.location.hash)
  useEffect(() => {
    if (!jobId) { setError(new Error('Invalid audit layout address. No drawing was opened.')); return }
    let active = true
    let session: LayoutSession | null = null
    const repository = new IndexedDbAuditRepository()
    void (async () => {
      try {
        const job = await repository.get(jobId)
        if (!job) throw new Error('This audit job does not exist in this browser.')
        const document = await repository.getLayout(jobId)
        const label = jobLayoutLabel(job)
        const project = editorReducer(createInitialEditorState(), {
          type: 'LOAD_PROJECT', project: { ...(document?.project ?? createInitialEditorState().project), projectName: label },
        }).project
        if (!active) return
        session = new LayoutSession(jobId, label, repository, document, project)
        setLoaded({ session, project })
      } catch (error) {
        if (active) setError(error)
      }
    })()
    return () => { active = false; session?.pause(); repository.close() }
  }, [jobId])

  const returnToAudit = async (dashboard = false, target?: EnvelopeTarget) => {
    if (!loaded || !jobId) return
    try {
      await loaded.session.flush()
      if (target) sessionStorage.setItem(RETURN_KEY, JSON.stringify(parseLayoutReturn({ jobId, section: 'envelope',
        envelope: { subsection: target.subsection, path: target.path ?? '' }, scrollTop: 0 })))
      const raw = dashboard ? null : sessionStorage.getItem(RETURN_KEY)
      const context = raw ? parseLayoutReturn(JSON.parse(raw)) : null
      if (dashboard) sessionStorage.removeItem(RETURN_KEY)
      leaving.current = true
      window.location.assign(returnHref(jobId, context))
    } catch (error) {
      setNavigationError(error instanceof Error ? error.message : 'Unable to save and return. Your drawing remains open.')
    }
  }
  if (loaded) loaded.session.onReturn = target => { void returnToAudit(false, target) }

  useEffect(() => {
    const session = loaded?.session
    const unload = (event: BeforeUnloadEvent) => {
      if (!leaving.current && session?.hasUnsaved()) { event.preventDefault(); event.returnValue = '' }
    }
    const hashChanged = () => {
      if (window.location.hash === initialHash.current) return
      if (session?.hasUnsaved()) {
        window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}${initialHash.current}`)
        setNavigationError('Finish saving before switching jobs. This editor remains attached to its original job.')
      } else {
        // A new document must validate and hydrate the destination before mounting any editor.
        setLoaded(null)
        window.location.reload()
      }
    }
    const restored = (event: PageTransitionEvent) => {
      if (!event.persisted) return
      leaving.current = false
      if (session?.hasUnsaved()) setNavigationError('Unsaved layout edits were retained. Finish saving before leaving.')
      else window.location.reload()
    }
    window.addEventListener('beforeunload', unload)
    window.addEventListener('hashchange', hashChanged)
    window.addEventListener('pageshow', restored)
    return () => {
      window.removeEventListener('beforeunload', unload)
      window.removeEventListener('hashchange', hashChanged)
      window.removeEventListener('pageshow', restored)
    }
  }, [loaded])

  if (!loaded) return <div className="modal-backdrop"><section className="text-modal" role="alert">
    <h2>{error ? 'Layout unavailable' : 'Opening job layout...'}</h2>
    <p>{error instanceof Error ? error.message : 'Checking the job and its saved layout before opening the editor.'}</p>
    {error !== null && <div className="modal-actions">
      <button type="button" onClick={() => window.location.reload()}>Retry</button>
      <a href="./audit.html#/">Recent Jobs</a>
    </div>}
  </section></div>
  return <>
    <App initialProject={loaded.project} integration={loaded.session} />
    {navigationError && <div className="modal-backdrop"><section className="text-modal" role="dialog" aria-modal="true" aria-label="Layout navigation blocked">
      <h2>Layout remains open</h2><p>{navigationError}</p>
      <p>Finish the current edit or use save details to retry. For a revision conflict, export with Save before reloading.</p>
      <div className="modal-actions">
        <button type="button" onClick={() => setNavigationError(null)}>Keep editing</button>
        <button type="button" onClick={() => { void returnToAudit() }}>Retry return</button>
        <button type="button" onClick={() => { void returnToAudit(true) }}>Save and return to Dashboard</button>
      </div>
    </section></div>}
  </>
}
