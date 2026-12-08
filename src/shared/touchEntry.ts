// Shared touch/keyboard behaviour for text entry; self-installs so both builds can load it without touching app code.
type Entry = HTMLInputElement | HTMLTextAreaElement

const NON_TEXT = new Set(['checkbox', 'radio', 'range', 'file', 'button', 'submit', 'reset', 'image', 'hidden', 'color',
  'date', 'time', 'datetime-local', 'month', 'week'])
const INTERACTIVE = 'input,textarea,select,button,label,a,summary,[role="button"],[contenteditable],[data-touch-entry-bar]'
const TOP_MARGIN = 48
const BOTTOM_MARGIN = 12

const STYLE = `
@media (pointer: coarse) {
  input:not([type=checkbox]):not([type=radio]):not([type=range]):not([type=file]), textarea, select { font-size: 16px !important; }
}
[data-touch-entry-bar] { position: fixed; left: 0; right: 0; bottom: var(--keyboard-inset, 0px); z-index: 100000; box-sizing: border-box;
  display: flex; align-items: center; gap: 12px; padding: 6px 12px calc(6px + env(safe-area-inset-bottom, 0px));
  background: #f4f7fc; border-top: 1px solid #c9d8ed; box-shadow: 0 -2px 8px rgba(7, 43, 91, 0.12); font-family: inherit; }
[data-touch-entry-bar][hidden] { display: none; }
[data-touch-entry-bar] span { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: #20385e; font-size: 14px; font-weight: 600; }
[data-touch-entry-bar] button { min-width: 88px; min-height: 44px; padding: 0 20px; border: 0; border-radius: 10px; color: #fff;
  background: linear-gradient(180deg, #1879e4, #0753c6); font: inherit; font-size: 16px; font-weight: 700; cursor: pointer; }
`

function isEntry(node: EventTarget | null): node is Entry {
  return (node instanceof HTMLTextAreaElement || node instanceof HTMLInputElement && !NON_TEXT.has(node.type)) &&
    !node.readOnly && !node.disabled
}

function labelOf(entry: Entry) {
  const text = entry.getAttribute('aria-label') ?? entry.labels?.[0]?.firstChild?.textContent ?? entry.labels?.[0]?.textContent ?? entry.placeholder
  return (text ?? '').replace(/\s+/g, ' ').trim().slice(0, 80)
}

function scrollerOf(entry: Entry): HTMLElement {
  for (let node = entry.parentElement; node; node = node.parentElement) {
    const { overflowY } = getComputedStyle(node)
    if (overflowY === 'auto' || overflowY === 'scroll') return node
  }
  return document.documentElement
}

function install() {
  const style = document.createElement('style')
  style.textContent = STYLE
  document.head.append(style)

  const bar = document.createElement('div')
  bar.setAttribute('data-touch-entry-bar', '')
  bar.setAttribute('role', 'toolbar')
  bar.setAttribute('aria-label', 'Keyboard actions')
  bar.hidden = true
  const title = document.createElement('span')
  const done = document.createElement('button')
  done.type = 'button'
  done.textContent = 'Done'
  bar.append(title, done)
  document.body.append(bar)
  // Keep focus on the field until the click so the button never races the blur.
  for (const type of ['pointerdown', 'mousedown']) bar.addEventListener(type, event => event.preventDefault())
  done.addEventListener('click', () => { if (isEntry(document.activeElement)) document.activeElement.blur() })

  const touch = () => matchMedia('(any-pointer: coarse)').matches
  const viewport = window.visualViewport
  let padded: { el: HTMLElement; inline: string; base: number } | undefined

  const restorePadding = () => {
    if (padded) padded.el.style.paddingBottom = padded.inline
    padded = undefined
  }
  const measureInset = () => {
    const inset = viewport ? Math.max(0, Math.round(window.innerHeight - viewport.height - viewport.offsetTop)) : 0
    document.documentElement.style.setProperty('--keyboard-inset', `${inset}px`)
    return inset
  }
  const reveal = () => {
    const entry = document.activeElement
    if (!isEntry(entry) || bar.hidden) return
    const inset = measureInset()
    const top = (viewport?.offsetTop ?? 0) + TOP_MARGIN
    const bottom = (viewport?.offsetTop ?? 0) + (viewport?.height ?? window.innerHeight) - bar.offsetHeight - BOTTOM_MARGIN
    const scroller = scrollerOf(entry)
    if (padded?.el !== scroller) {
      restorePadding()
      padded = { el: scroller, inline: scroller.style.paddingBottom, base: parseFloat(getComputedStyle(scroller).paddingBottom) || 0 }
    }
    scroller.style.paddingBottom = `${padded.base + inset + bar.offsetHeight}px`
    const rect = entry.getBoundingClientRect()
    const delta = rect.height > bottom - top || rect.top < top ? rect.top - top : rect.bottom > bottom ? rect.bottom - bottom : 0
    if (Math.abs(delta) > 1) {
      if (scroller === document.documentElement) window.scrollBy(0, delta)
      else scroller.scrollTop += delta
    }
  }
  let frame = 0
  const queueReveal = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(reveal) }

  document.addEventListener('focusin', event => {
    const entry = event.target
    if (!isEntry(entry)) return
    if (!entry.hasAttribute('enterkeyhint') && entry instanceof HTMLInputElement) entry.enterKeyHint = 'done'
    if (entry instanceof HTMLInputElement && entry.type === 'number' && !entry.hasAttribute('inputmode') && entry.min !== '' && Number(entry.min) >= 0) {
      entry.inputMode = /^\d+$/.test(entry.step || '1') ? 'numeric' : 'decimal'
    }
    if (!touch()) return
    title.textContent = labelOf(entry)
    bar.hidden = false
    queueReveal()
    setTimeout(queueReveal, 350)
  })
  document.addEventListener('focusout', () => setTimeout(() => {
    if (isEntry(document.activeElement)) return
    bar.hidden = true
    restorePadding()
    document.documentElement.style.setProperty('--keyboard-inset', '0px')
  }, 0))
  viewport?.addEventListener('resize', queueReveal)
  viewport?.addEventListener('scroll', measureInset)

  // Enter finishes single-line entry; forms keep their native submit and handled keys are left alone.
  document.addEventListener('keydown', event => {
    const entry = event.target
    if (event.key !== 'Enter' || event.defaultPrevented || event.isComposing || event.shiftKey) return
    if (entry instanceof HTMLInputElement && isEntry(entry) && !entry.form) entry.blur()
  })
  // Tapping inert space dismisses the keyboard; click (not pointerdown) so scrolling never dismisses it.
  document.addEventListener('click', event => {
    if (isEntry(document.activeElement) && event.target instanceof Element && !event.target.closest(INTERACTIVE)) document.activeElement.blur()
  })
}

if (typeof document !== 'undefined') {
  if (document.body) install()
  else document.addEventListener('DOMContentLoaded', install, { once: true })
}
