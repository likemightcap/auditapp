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

export function SubsectionNavigation<Id extends string>({ items, selected, onSelect, panelId, contextual = false, label = 'Job information subsections' }: {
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
    }
    const observer = new ResizeObserver(update)
    observer.observe(element)
    if (element.firstElementChild) observer.observe(element.firstElementChild)
    update()
    return () => observer.disconnect()
  }, [contextual])
  if (!items.some(({ id }) => id === selected)) throw new Error('Unknown subsection.')
  return <nav className={`audit-subsection-navigation${contextual ? ' audit-contextual-navigation' : ' is-stacked'}`} aria-label="Subsection navigation">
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
          strip.current?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[destination]?.focus({ preventScroll: true })
        }}><Icon name={item.icon} /><span>{item.navLabel}</span>
          {contextual && <StatusMarker state={item.status ?? 'not_configured'} compact />}</button>)}
    </div>
  </nav>
}
