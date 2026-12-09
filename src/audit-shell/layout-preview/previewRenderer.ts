import type { LayoutDocument } from '../../layout/layoutDocument'
import { FloorSceneClient } from '../../layout-export/renderClient'
import type { ProjectFrame } from '../../layout-export/projectFrame'
import type { ZoneOverlay } from '../../domain/hvac/zones'

export const previewStyle = {
  themePreset: 'light', hueColor: null, hideGrid: true, hideLabels: false,
  hideLinearFeetMarkers: false, hideUtilities: false, hideZones: false,
} as const

export function previewKey(layout: LayoutDocument, floorId: string, zones: readonly ZoneOverlay[] = []) {
  return JSON.stringify([layout.jobId, layout.id, layout.revision, floorId, previewStyle, zones])
}

const completed = new Map<string, Blob>()
const maximumCachedPreviews = 16
const frames = new Map<string, ProjectFrame>()

export class FloorPreviewRenderer {
  private client = new FloorSceneClient('./audit.html')
  private queue: Promise<unknown> = Promise.resolve()
  private cache = new Map<string, Promise<Blob>>()
  private disposed = false
  private pending = 0

  render(layout: LayoutDocument, floorId: string, zones: ZoneOverlay[] = []): Promise<Blob> {
    const key = previewKey(layout, floorId, zones)
    const ready = completed.get(key)
    if (ready) {
      completed.delete(key)
      completed.set(key, ready)
      return Promise.resolve(ready)
    }
    const cached = this.cache.get(key)
    if (cached) return cached
    this.pending++
    const result = this.queue.then(async () => {
      if (this.disposed) throw new Error('The preview was closed.')
      const revision = JSON.stringify([layout.jobId, layout.id, layout.revision])
      const { image, frame } = await this.client.render(layout.project, floorId, previewStyle, frames.get(revision), zones)
      if (!frames.has(revision)) {
        frames.set(revision, frame)
        const oldest = frames.keys().next()
        if (frames.size > maximumCachedPreviews && !oldest.done) frames.delete(oldest.value)
      }
      return image
    }).then(blob => {
      if (!this.disposed) {
        completed.set(key, blob)
        const oldest = completed.keys().next()
        if (completed.size > maximumCachedPreviews && !oldest.done) completed.delete(oldest.value)
      }
      return blob
    }).finally(() => {
      this.cache.delete(key)
      if (--this.pending === 0) this.client.close()
    })
    this.cache.set(key, result)
    this.queue = result.then(() => undefined, () => undefined)
    return result
  }

  invalidate(layout: LayoutDocument, floorId: string, zones: ZoneOverlay[] = []) {
    completed.delete(previewKey(layout, floorId, zones))
  }

  dispose() {
    this.disposed = true
    this.client.close()
    this.cache.clear()
  }
}
