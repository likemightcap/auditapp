import { useEffect, useRef, useState } from 'react'
import { Icon, type IconName } from './Icon'
import { StatusMarker } from './DesignSystem'
import type { CompletionState } from './progress'
import './subsection-navigation.css'

export interface SubsectionTab<Id extends string> {
  id: Id
  navLabel: string
  icon: IconName
  status?: CompletionState
}

export function SubsectionNavigation<Id extends string>({ items, selected, onSelect, panelId, contextual = true, label = 'Job information subsections' }: {
  items: readonly SubsectionTab<Id>[]
  selected: Id
  onSelect: (id: Id) => void
  panelId: string
  label?: string
  contextual?: boolean
}) {
  const strip = useRef<HTMLDivElement>(null)
  const [vertical, setVertical] = useState(false)
  useEffect(() => {
    if (!contextual || !strip.current) return
    const element = strip.current
    const update = () => {
      const style = getComputedStyle(element)
      setVertical(style.display === 'flex' && style.flexDirection === 'column')
      element.querySelector<HTMLElement>('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    }
    const observer = new ResizeObserver(update)
    observer.observe(element)
    if (element.firstElementChild) observer.observe(element.firstElementChild)
    update()
    return () => observer.disconnect()
  }, [contextual, selected])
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
        data-subsection={item.id} aria-selected={selected === item.id} aria-controls={panelId}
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
          {contextual && <StatusMarker state={item.status ?? 'not_configured'} compact />}</button>)}
    </div>
  </nav>
    {contextual && items.length > 1 && <div className="audit-subsection-pager" role="group" aria-label={`${label}: previous and next`}>
      <button type="button" className="audit-button audit-button-secondary" disabled={index === 0}
        aria-label="Previous subsection" aria-controls={panelId} onClick={event => step(-1, event.currentTarget)}><Icon name="previous" /></button>
      <button type="button" className="audit-button audit-button-secondary" disabled={index === items.length - 1}
        aria-label="Next subsection" aria-controls={panelId} onClick={event => step(1, event.currentTarget)}><Icon name="next" /></button>
    </div>}
  </>
}
