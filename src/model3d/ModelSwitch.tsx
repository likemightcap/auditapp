import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useEditor } from '../state/EditorContext'
import { IndexedDbAuditRepository } from '../repositories/IndexedDbAuditRepository'
import { canModel } from './canModel'
import { readConstruction } from './construction'

async function recordedConstruction(jobId: string) {
  const repository = new IndexedDbAuditRepository()
  try {
    return readConstruction(await repository.get(jobId))
  } finally {
    repository.close()
  }
}

export function ModelSwitch() {
  const {
    state: { project },
    integration,
  } = useEditor()
  const ready = canModel(project)
  const [open, setOpen] = useState(() =>
    Boolean(integration && ready && new URLSearchParams(window.location.search).get('view') === '3d'),
  )
  const [html, setHtml] = useState('')
  const [error, setError] = useState('')
  const modal = useRef<HTMLDialogElement>(null)
  const frame = useRef<HTMLIFrameElement>(null)

  useEffect(() => {
    if (!integration) return
    const url = new URL(window.location.href)
    if (url.searchParams.get('view') !== '3d') return
    // Consume the shortcut once. Reloading after switching to 2D stays in the editor.
    url.searchParams.delete('view')
    window.history.replaceState(window.history.state, '', url)
  }, [integration])

  useEffect(() => {
    if (!open) return
    const dialog = modal.current!
    dialog.showModal()
    const task = new AbortController()
    const close = (event: MessageEvent) => {
      if (event.source !== frame.current?.contentWindow) return
      if (event.data?.type === 'home-layout-close-3d') setOpen(false)
      if (event.data?.type === 'home-layout-open-audit' && integration) {
        setOpen(false)
        integration.onReturn({ subsection: String(event.data.subsection), path: String(event.data.path) })
      }
      if (event.data?.type === 'home-layout-return-job') {
        // Uncover the editor so a failed save can offer its normal recovery actions.
        setOpen(false)
        if (integration) integration.onReturn()
        else window.history.back()
      }
    }
    // Keep the underlying map's global Delete / undo shortcuts out of the dialog.
    const intercept = (event: KeyboardEvent) => {
      event.stopImmediatePropagation()
      if (event.key === 'Escape') setOpen(false)
    }
    window.addEventListener('message', close)
    window.addEventListener('keydown', intercept, true)
    void Promise.all([import('./document'), integration && recordedConstruction(integration.jobId)])
      .then(([{ modelDocument }, construction]) => modelDocument(project, task.signal, 'viewer', construction))
      .then((document) => {
        if (!task.signal.aborted) setHtml(document)
      })
      .catch((reason) => {
        if (!task.signal.aborted)
          setError(reason instanceof Error ? reason.message : 'Could not generate this model.')
      })
    return () => {
      task.abort()
      setHtml('')
      window.removeEventListener('message', close)
      window.removeEventListener('keydown', intercept, true)
      dialog.close()
    }
  }, [open, project, integration])

  return (
    <>
      <button
        className="model-toggle"
        type="button"
        aria-label="3D model"
        aria-haspopup="dialog"
        disabled={!ready}
        title={ready ? 'Open 3D model' : 'Draw a footprint to view in 3D'}
        onClick={() => {
          setHtml('')
          setError('')
          setOpen(true)
        }}
      >
        <svg
          width="18"
          height="18"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.65"
          aria-hidden="true"
        >
          <path d="M12 2 2.8 7v10l9.2 5 9.2-5V7z M2.8 7l9.2 5 9.2-5 M12 12v10" />
        </svg>
        3D<span> Model</span>
      </button>
      {open &&
        createPortal(
          <dialog
            className="model-view"
            ref={modal}
            aria-label="3D home model"
            onCancel={() => setOpen(false)}
          >
            {html ? (
              <iframe
                title="Interactive 3D model"
                ref={frame}
                srcDoc={html}
                sandbox="allow-scripts allow-downloads"
              />
            ) : (
              <div className="model-loading">
                <p role={error ? 'alert' : 'status'}>{error || 'Building the model and floor plans…'}</p>
                <button type="button" onClick={() => setOpen(false)}>
                  Return to 2D Layout
                </button>
              </div>
            )}
          </dialog>,
          document.body,
        )}
    </>
  )
}
