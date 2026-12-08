import { useContext, useEffect, useRef, useState } from 'react'
import { Icon, type IconName } from './Icon'
import { StatusMarker } from './DesignSystem'
import type { CompletionState } from './progress'
import { useSubsectionCompletion } from './review/ReviewContext'
import { AttachmentContext } from './attachments/AttachmentContext'
import './subsection-navigation.css'

export interface SubsectionTab<Id extends string> {
  id: Id
  navLabel: string
  icon: IconName
  status?: CompletionState
}

export function SubsectionNavigation<Id extends string>({ items: sourceItems, selected: sourceSelected, onSelect: selectSource, panelId, contextual = true, label = 'Job information subsections' }: {
  items: readonly SubsectionTab<Id>[]
  selected: Id
  onSelect: (id: Id) => void
  panelId: string
  label?: string
  contextual?: boolean
}) {
  const attachments = useContext(AttachmentContext)
  const register = attachments?.groups
  useEffect(() => { register?.(sourceItems, sourceSelected) }, [register, sourceItems, sourceSelected])
  const items: readonly SubsectionTab<string>[] = attachments ? [
    ...sourceItems,
    ...(attachments.photos ? [{ id: 'photos', navLabel: 'Photos', icon: 'gallery' as const }] : []),
  ] : sourceItems
  const supplemental = attachments?.selected ?? null
  const selected = supplemental ?? sourceSelected
  const onSelect = (id: string) => {
    if (attachments && id === 'photos') attachments.select(id)
    else {
      attachments?.select(null)
      const item = sourceItems.find(option => option.id === id)
      if (item) selectSource(item.id)
    }
  }
  const target = (id: string) => attachments && id === 'photos' ? `${panelId}-${id}` : panelId
  const strip = useRef<HTMLDivElement>(null)
  const completion = useSubsectionCompletion()
  const [vertical, setVertical] = useState(false)
  const [overflow, setOverflow] = useState({ start: false, end: false })
  useEffect(() => {
    const element = strip.current
    if (!contextual || !element) return
    const update = () => setOverflow({
      start: element.scrollLeft > 4,
      end: element.scrollLeft + element.clientWidth < element.scrollWidth - 4,
    })
    element.addEventListener('scroll', update, { passive: true })
    const observer = new ResizeObserver(update)
    observer.observe(element)
    update()
    return () => { element.removeEventListener('scroll', update); observer.disconnect() }
  }, [contextual, items.length])
  useEffect(() => {
    if (!contextual || !strip.current) return
    const element = strip.current
    const update = () => {
      const style = getComputedStyle(element)
      setVertical(style.display === 'flex' && style.flexDirection === 'column')
    }
    const observer = new ResizeObserver(update)
    observer.observe(element)
    if (element.firstElementChild) observer.observe(element.firstElementChild)
    update()
    return () => observer.disconnect()
  }, [contextual])
  useEffect(() => {
    if (contextual) strip.current?.querySelector<HTMLElement>('[aria-selected="true"]')
      ?.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' })
  }, [contextual, selected, vertical])
  const index = items.findIndex(({ id }) => id === selected)
  if (index < 0) throw new Error('Unknown subsection.')
  const step = (offset: -1 | 1, button: HTMLButtonElement) => {
    const destination = index + offset
    onSelect(items[destination].id)
    if (document.activeElement === button && (destination + offset < 0 || destination + offset >= items.length)) {
      strip.current?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[destination]?.focus({ preventScroll: true })
    }
  }
  return <><nav className={`audit-subsection-navigation${contextual ? ' audit-contextual-navigation' : ' is-stacked'}`} aria-label="Subsection navigation">
    <div ref={strip} className="audit-subsection-strip" role="tablist" aria-label={label}
      aria-orientation={contextual && vertical ? 'vertical' : 'horizontal'}>
      {items.map((item, position) => <button key={item.id} type="button" role="tab" id={`${panelId}-tab-${item.id}`}
        data-subsection={item.id} aria-selected={selected === item.id} aria-controls={target(item.id)}
        tabIndex={selected === item.id ? 0 : -1} onClick={() => onSelect(item.id)}
        onKeyDown={(event) => {
          const destination = event.key === 'ArrowRight' || contextual && event.key === 'ArrowDown' ? (position + 1) % items.length :
            event.key === 'ArrowLeft' || contextual && event.key === 'ArrowUp' ? (position + items.length - 1) % items.length :
              event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1 : null
          if (destination === null) return
          event.preventDefault()
          onSelect(items[destination].id)
          const tab = strip.current?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[destination]
          tab?.focus({ preventScroll: true })
          tab?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
        }}><Icon name={item.icon} /><span>{item.navLabel}</span>
          {contextual && <StatusMarker state={completion(item.id) ?? item.status ?? 'not_configured'} compact />}</button>)}
    </div>
    {contextual && !vertical && overflow.start && <span className="audit-subsection-more" data-edge="start" aria-hidden="true"><Icon name="next" /></span>}
    {contextual && !vertical && overflow.end && <span className="audit-subsection-more" data-edge="end" aria-hidden="true"><Icon name="next" /></span>}
  </nav>
    {contextual && items.length > 1 && <div className="audit-subsection-pager" role="group" aria-label={`${label}: previous and next`}>
      <button type="button" className="audit-button audit-button-secondary" disabled={index === 0}
        aria-label="Previous subsection" aria-controls={target(selected)} onClick={event => step(-1, event.currentTarget)}><Icon name="previous" /></button>
      <button type="button" className="audit-button audit-button-secondary" disabled={index === items.length - 1}
        aria-label="Next subsection" aria-controls={target(selected)} onClick={event => step(1, event.currentTarget)}><Icon name="next" /></button>
    </div>}
    {supplemental && <div id={target(supplemental)} className="audit-info-body audit-scroll-region audit-attachment-panel"
      role="tabpanel" aria-labelledby={`${panelId}-tab-${supplemental}`} tabIndex={0}>
      {attachments?.renderPanel(supplemental)}
    </div>}
  </>
}
