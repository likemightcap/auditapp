import type { LayoutDocument } from '../../layout/layoutDocument'
import type { Project } from '../../types'

export const previewStyle = {
  themePreset: 'light', hueColor: null, hideGrid: true, hideLabels: false,
  hideLinearFeetMarkers: false, hideUtilities: false,
} as const

export function previewKey(layout: LayoutDocument, floorId: string) {
  return JSON.stringify([layout.jobId, layout.id, layout.revision, floorId, previewStyle])
}

const completed = new Map<string, Blob>()
const maximumCachedPreviews = 16

export class FloorPreviewRenderer {
  private frame: HTMLIFrameElement | null = null
  private queue: Promise<unknown> = Promise.resolve()
  private cache = new Map<string, Promise<Blob>>()
  private disposed = false
  private pending = 0
  private cancel: (() => void) | null = null

  render(layout: LayoutDocument, floorId: string): Promise<Blob> {
    const key = previewKey(layout, floorId)
    const ready = completed.get(key)
    if (ready) {
      completed.delete(key)
      completed.set(key, ready)
      return Promise.resolve(ready)
    }
    const cached = this.cache.get(key)
    if (cached) return cached
    this.pending++
    const result = this.queue.then(() => this.capture(layout.project, floorId)).then(blob => {
      if (!this.disposed) {
        completed.set(key, blob)
        const oldest = completed.keys().next()
        if (completed.size > maximumCachedPreviews && !oldest.done) completed.delete(oldest.value)
      }
      return blob
    }).finally(() => {
      this.cache.delete(key)
      if (--this.pending === 0) this.removeFrame()
    })
    this.cache.set(key, result)
    this.queue = result.then(() => undefined, () => undefined)
    return result
  }

  invalidate(layout: LayoutDocument, floorId: string) {
    completed.delete(previewKey(layout, floorId))
  }

  private async capture(project: Project, floorId: string): Promise<Blob> {
    if (this.disposed) throw new Error('The preview was closed.')
    const frame = this.frame ?? document.createElement('iframe')
    const initial = !this.frame
    return new Promise<Blob>((resolve, reject) => {
      const origin = window.location.origin
      const id = crypto.randomUUID()
      const finish = (result: Blob | Error) => {
        window.removeEventListener('message', receive)
        window.clearTimeout(timeout)
        this.cancel = null
        if (result instanceof Error) reject(result)
        else resolve(result)
      }
      const send = () => frame.contentWindow?.postMessage({ type: 'layout-preview-render', id, project, floorId }, origin)
      const receive = (event: MessageEvent) => {
        if (event.source !== frame.contentWindow || event.origin !== origin) return
        if (event.data?.type === 'layout-preview-ready' && initial) send()
        if (event.data?.type !== 'layout-preview-result' || event.data.id !== id) return
        if (event.data.image instanceof Blob && event.data.image.type === 'image/svg+xml') finish(event.data.image)
        else finish(new Error('The floor could not be rendered.'))
      }
      const timeout = window.setTimeout(() => {
        finish(new Error('The floor preview timed out.'))
        this.removeFrame()
      }, 8000)
      this.cancel = () => finish(new Error('The preview was closed.'))
      window.addEventListener('message', receive)
      if (initial) {
        this.frame = frame
        frame.src = './audit.html?floor-preview=1'
        frame.title = 'Floor preview renderer'
        frame.tabIndex = -1
        frame.inert = true
        frame.setAttribute('aria-hidden', 'true')
        frame.className = 'audit-floor-render-frame'
        document.body.append(frame)
      } else send()
    })
  }

  private removeFrame() {
    this.frame?.remove()
    this.frame = null
  }

  dispose() {
    this.disposed = true
    this.cancel?.()
    this.removeFrame()
    this.cache.clear()
  }
}
