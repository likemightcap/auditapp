import { useEffect, useRef, useState, type ReactNode } from 'react'
import { RecordRequirement } from './DesignSystem'
import { Icon } from './Icon'
import type { IconName } from './Icon'
import './record-card.css'

/** One saved record: a readable summary when closed, its full entry form when open. */
export function RecordCard({ path, title, subtitle, picture, icon = 'edit', facts, missing = [], value, source, open, isNew = false, changed = false, blocked = false,
  onOpen, onDone, onCancel, onDelete, deleteNote = 'Delete this record?', actions, tone, children }: {
  path: string; title: string; subtitle?: string; picture?: string | null; icon?: IconName
  facts: readonly (string | null | undefined | false)[]
  missing?: readonly (string | false | null | undefined)[]
  value?: ReactNode; source?: ReactNode; open: boolean; isNew?: boolean; changed?: boolean; blocked?: boolean
  onOpen: () => void; onDone: () => void; onCancel: () => void; onDelete?: () => void; deleteNote?: string
  actions?: ReactNode; tone?: string; children: ReactNode
}) {
  const card = useRef<HTMLElement>(null)
  const [visited, setVisited] = useState(open)
  const [confirm, setConfirm] = useState(false)
  useEffect(() => { if (open) setVisited(true); else setConfirm(false) }, [open])
  useEffect(() => {
    if (!open || !isNew) return
    card.current?.scrollIntoView({ block: 'nearest', behavior: 'instant' })
    card.current?.querySelector<HTMLElement>('.audit-record-body button, .audit-record-body input, .audit-record-body select')?.focus({ preventScroll: true })
  }, [open, isNew])
  const needs = missing.filter(Boolean)
  const summary = facts.filter(Boolean).join(' · ')
  return <section ref={card} className="audit-record-card" data-open={open} data-new={isNew || undefined} data-tone={tone} aria-label={title}>
    <header>
      <button type="button" className="audit-record-toggle" aria-expanded={open} onClick={open ? onDone : onOpen}>
        {picture ? <img src={picture} alt="" /> : <span className="audit-record-icon"><Icon name={icon} /></span>}
        <span className="audit-card-summary"><strong>{title}</strong>
          {open ? subtitle && <small>{subtitle}</small> : <>
            {summary && <small>{summary}</small>}
            {needs.length > 0 && <small className="audit-record-missing">Missing: {needs.join(', ')}</small>}</>}
          {blocked && !open && <small className="audit-record-missing" role="alert">An entry needs correcting</small>}</span>
        {source && <span className="audit-source-chip"><Icon name="layout" />{source}</span>}
        {!open && value && <span className="audit-record-amount">{value}</span>}
        <Icon name={open ? 'chevron-up' : 'chevron-down'} />
      </button>
      <RecordRequirement path={path} />
      {/* Review opens a record by its stable path. Unlike the toggle, this never closes one. */}
      <button type="button" hidden data-review-record={path} onClick={() => { if (!open) onOpen() }} />
    </header>
    {(open || visited) && <div className="audit-record-body" hidden={!open}>
      {children}
      <footer>
        {onDelete && !isNew && (confirm ? <><span role="alert">{deleteNote}</span>
          <button type="button" className="audit-attic-delete" onClick={onDelete}>Confirm delete</button>
          <button type="button" className="audit-button audit-button-secondary" onClick={() => setConfirm(false)}>Keep</button></>
          : <button type="button" className="audit-attic-delete" onClick={() => setConfirm(true)}>Delete</button>)}
        {actions}
        {!confirm && <span className="audit-record-actions">
          {(isNew || changed) && <button type="button" className="audit-button audit-button-secondary" onClick={onCancel}>{isNew ? 'Cancel' : 'Undo changes'}</button>}
          <button type="button" className="audit-button" disabled={blocked} onClick={onDone}><Icon name="check" />Done</button></span>}
      </footer>
    </div>}
  </section>
}

/** Rows of related entries under a short heading. */
export function EntryGroup({ title, note, children, wide = false }: { title?: string; note?: ReactNode; children: ReactNode; wide?: boolean }) {
  return <section className="audit-entry-group" data-wide={wide || undefined}>
    {title && <h4>{title}</h4>}
    <div className="audit-entry-grid">{children}</div>
    {note && <p className="audit-entry-note">{note}</p>}
  </section>
}
/** Uncommon details stay one tap away inside the same card. */
export function MoreDetails({ label = 'More details', open = false, children }: { label?: string; open?: boolean; children: ReactNode }) {
  return <details className="audit-entry-more" open={open || undefined}><summary>{label}<Icon name="chevron-down" /></summary><div>{children}</div></details>
}
