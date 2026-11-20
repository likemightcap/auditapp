import { useEffect } from 'react'
import type { RefObject } from 'react'

export function useAuditViewport(shell: RefObject<HTMLDivElement | null>) {
  useEffect(() => {
    const element = shell.current
    if (!element) return
    const viewport = window.visualViewport
    const update = () => {
      // Follow keyboard/browser-chrome changes, without reflowing native pinch zoom.
      if (viewport && viewport.scale !== 1) return
      const height = viewport?.height ?? window.innerHeight
      element.style.setProperty('--audit-viewport-height', height < window.innerHeight - 1 ? `${height}px` : '100dvh')
      element.style.setProperty('--audit-viewport-width', viewport && viewport.width < window.innerWidth - 1 ? `${viewport.width}px` : '100%')
      element.style.setProperty('--audit-viewport-top', `${viewport?.offsetTop ?? 0}px`)
      element.style.setProperty('--audit-viewport-left', `${viewport?.offsetLeft ?? 0}px`)
      element.dataset.compactHeight = String(height < 560)
      const active = document.activeElement
      if (active instanceof HTMLElement && active.matches('input, textarea, select')) {
        const panel = active.closest<HTMLElement>('.audit-attic-modal-body, .audit-scroll-region')
        if (panel) {
          const field = active.getBoundingClientRect()
          const bounds = panel.getBoundingClientRect()
          const padding = Math.min(12, Math.max(0, (bounds.height - field.height) / 2))
          if (field.bottom > bounds.bottom) panel.scrollTop += field.bottom - bounds.bottom + padding
          else if (field.top < bounds.top) panel.scrollTop -= bounds.top - field.top + padding
        }
      }
    }
    update()
    viewport?.addEventListener('resize', update)
    viewport?.addEventListener('scroll', update)
    window.addEventListener('resize', update)
    return () => {
      viewport?.removeEventListener('resize', update)
      viewport?.removeEventListener('scroll', update)
      window.removeEventListener('resize', update)
    }
  }, [shell])
}
