import { useEffect, useRef } from 'react'

export function useEditingDialog(protectDraft = true) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const element = dialog.current
    const previousFocus = document.activeElement
    const workspace = element?.closest('.audit-contextual-workspace')
    element?.showModal()
    const prevent = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = '' }
    if (protectDraft) window.addEventListener('beforeunload', prevent)
    return () => {
      if (protectDraft) window.removeEventListener('beforeunload', prevent)
      element?.close()
      queueMicrotask(() => {
        if (previousFocus instanceof HTMLElement && previousFocus.isConnected) previousFocus.focus({ preventScroll: true })
        else workspace?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]')?.focus({ preventScroll: true })
      })
    }
  }, [protectDraft])
  return dialog
}
