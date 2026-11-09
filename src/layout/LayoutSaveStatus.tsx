import { useState, useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'
import type { LayoutSession } from './LayoutSession'

export function LayoutSaveStatus({ session, level }: { session: LayoutSession; level?: string }) {
  const state = useSyncExternalStore(session.subscribe, session.getSnapshot)
  const [open, setOpen] = useState(false)
  const label = state.error ? 'Save failed' : state.busy ? 'Editing' :
    state.status === 'saving' || state.status === 'pending' ? 'Saving...' :
      state.status === 'saved' ? 'Saved locally' : 'Not started'
  return <>
    <button type="button" aria-label={`Layout: ${label}. Save details`} onClick={() => setOpen(true)}
      style={{ font: 'inherit', fontSize: 12, color: 'inherit', background: 'transparent', border: 0, minHeight: 44, minWidth: 44, maxWidth: 96 }}>
      {level && <span style={{ display: 'block' }}>{level}</span>}
      <span role="status">{label}</span>
    </button>
    {open && createPortal(<div className="modal-backdrop">
      <section className="text-modal" role="dialog" aria-modal="true" aria-label="Layout save status">
        <h2>{label}</h2>
        <p>{session.label}</p>
        <p>{state.error instanceof Error ? state.error.message : state.busy
          ? 'Finish or cancel the current edit. Only completed edits are saved.'
          : 'This layout is saved only in this browser, for this audit job. Use Save for a portable JSON backup.'}</p>
        {state.error !== null && <p>Your drawing remains in the editor. Retry storage errors, or export with Save before reloading after a conflict. Retrying never overwrites a newer revision.</p>}
        <div className="modal-actions">
          {state.error !== null && <button type="button" onClick={() => { void session.retry() }}>Retry save</button>}
          <button type="button" onClick={() => setOpen(false)}>Close</button>
        </div>
      </section>
    </div>, document.body)}
  </>
}
