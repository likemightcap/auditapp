import { useEffect, useState } from 'react'
import type { LayoutDocument } from '../../layout/layoutDocument'

const snapshots = new Map<string, Blob>()

async function exterior(layout: LayoutDocument, signal: AbortSignal) {
  const key = JSON.stringify([layout.jobId, layout.id, layout.revision])
  const cached = snapshots.get(key)
  if (cached) return cached

  const { modelDocument } = await import('../../model3d/document')
  const html = await modelDocument(layout.project, signal, 'snapshot')
  signal.throwIfAborted()
  // Reuse the viewer's geometry, materials, lighting and default camera. Only
  // the resulting image stays in the grid, releasing WebGL between previews.
  const frame = document.createElement('iframe')
  frame.sandbox.add('allow-scripts')
  frame.srcdoc = html
  frame.title = 'Exterior preview renderer'
  frame.inert = true
  frame.setAttribute('aria-hidden', 'true')
  frame.style.cssText =
    'position:fixed;top:0;left:0;width:1px;height:1px;opacity:0;border:0;pointer-events:none'
  const image = await new Promise<Blob>((resolve, reject) => {
    const finish = (blob?: Blob) => {
      clearTimeout(timeout)
      window.removeEventListener('message', receive)
      signal.removeEventListener('abort', cancel)
      frame.remove()
      if (blob instanceof Blob && blob.type === 'image/png') resolve(blob)
      else reject(new Error('The exterior preview could not be rendered.'))
    }
    const cancel = () => finish()
    const receive = (event: MessageEvent) => {
      if (event.source === frame.contentWindow && event.data?.type === 'home-layout-snapshot')
        finish(event.data.image)
    }
    const timeout = window.setTimeout(cancel, 30000)
    signal.addEventListener('abort', cancel, { once: true })
    window.addEventListener('message', receive)
    document.body.append(frame)
  })
  snapshots.set(key, image)
  const oldest = snapshots.keys().next()
  if (snapshots.size > 6 && !oldest.done) snapshots.delete(oldest.value)
  return image
}

/** Object URL of the exterior snapshot, 'error', or null while it renders. */
export function useExterior(layout: LayoutDocument) {
  const [result, setResult] = useState<string | null>(null)
  useEffect(() => {
    const controller = new AbortController()
    let url: string | undefined
    setResult(null)
    void exterior(layout, controller.signal)
      .then((image) => {
        if (controller.signal.aborted) return
        url = URL.createObjectURL(image)
        setResult(url)
      })
      .catch(() => {
        if (!controller.signal.aborted) setResult('error')
      })
    return () => {
      controller.abort()
      if (url) URL.revokeObjectURL(url)
    }
  }, [layout])
  return result
}
