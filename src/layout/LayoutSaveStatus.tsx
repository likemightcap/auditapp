import { useState, useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'
import type { LayoutSession } from './LayoutSession'

export function LayoutSaveStatus({ session }: { session: LayoutSession }) {
  const state = useSyncExternalStore(session.subscribe, session.getSnapshot)
  const [open, setOpen] = useState(false)
  const label = state.error ? 'Save failed' : state.busy ? 'Editing' :
    state.status === 'saving' || state.status === 'pending' ? 'Saving...' :
      state.status === 'saved' ? 'Saved locally' : 'Not started'
  return <>
    <button type="button" aria-label={`Layout: ${label}. Save details`} onClick={() => setOpen(true)}
      className={`save-status${state.error ? ' has-error' : ''}`}>
      {!state.error && state.status === 'saved' && !state.busy &&
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5" /></svg>}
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
