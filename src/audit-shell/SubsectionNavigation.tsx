import { useRef } from 'react'
import { Icon, type IconName } from './Icon'
import './subsection-navigation.css'

export interface SubsectionTab<Id extends string> {
  id: Id
  navLabel: string
  icon: IconName
}

export function SubsectionNavigation<Id extends string>({ items, selected, onSelect, panelId, label = 'Job information subsections' }: {
  items: readonly SubsectionTab<Id>[]
  selected: Id
  onSelect: (id: Id) => void
  panelId: string
  label?: string
}) {
  const strip = useRef<HTMLDivElement>(null)
  if (!items.some(({ id }) => id === selected)) throw new Error('Unknown subsection.')
  return <nav className="audit-subsection-navigation is-stacked" aria-label="Subsection navigation">
    <div ref={strip} className="audit-subsection-strip" role="tablist" aria-label={label}
      aria-orientation="horizontal">
      {items.map((item, position) => <button key={item.id} type="button" role="tab" id={`${panelId}-tab-${item.id}`}
        data-subsection={item.id} aria-selected={selected === item.id} aria-controls={panelId}
        tabIndex={selected === item.id ? 0 : -1} onClick={() => onSelect(item.id)}
        onKeyDown={(event) => {
          const destination = event.key === 'ArrowRight' ? (position + 1) % items.length :
            event.key === 'ArrowLeft' ? (position + items.length - 1) % items.length :
              event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1 : null
          if (destination === null) return
          event.preventDefault()
          onSelect(items[destination].id)
          strip.current?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[destination]?.focus({ preventScroll: true })
        }}><Icon name={item.icon} /><span>{item.navLabel}</span></button>)}
    </div>
  </nav>
}
