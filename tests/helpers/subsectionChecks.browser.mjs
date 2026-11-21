export function checkSubsectionAccess() {
  const tabs = [...document.querySelectorAll('[role="tab"]')]
  if (!tabs.length) throw new Error('No subsection controls found.')
  const visible = tab => {
    const r = tab.getBoundingClientRect()
    return r.width >= 44 && r.height >= 44 && r.left >= 0 && r.right <= innerWidth + 1 &&
      r.top >= 0 && r.bottom <= innerHeight + 1 &&
      tab.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2))
  }
  for (const tab of tabs) {
    tab.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' })
    if (!visible(tab)) {
      const r = tab.getBoundingClientRect()
      throw new Error(`Unreachable subsection: ${tab.dataset.subsection} ${JSON.stringify({
        viewport: [innerWidth, innerHeight], rect: r.toJSON(),
        hit: document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)?.className,
      })}`)
    }
  }
  const selected = tabs.find(tab => tab.getAttribute('aria-selected') === 'true')
  selected?.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' })
  if (!selected || !visible(selected)) throw new Error('Selected subsection is obscured.')
  return true
}
