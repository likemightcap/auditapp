import type { ExportPdfStyleOptions } from '../components/ExportPdfModal'
import type { Project } from '../types'
import { floorViewport, type ProjectFrame } from './projectFrame'
import type { ZoneOverlay } from '../domain/hvac/zones'
import { loadMapZoneOverlays } from '../hvac-zones/overlay'

export type FloorRenderRequest = {
  id: string
  project: Project
  floorId: string
  options: ExportPdfStyleOptions
  frame?: ProjectFrame
  zones?: ZoneOverlay[]
  zoneIds?: string[]
}

export class FloorSceneClient {
  private iframe: HTMLIFrameElement | null = null
  private cancel: (() => void) | null = null
  private readonly documentUrl: './index.html' | './audit.html'

  constructor(documentUrl: './index.html' | './audit.html') {
    this.documentUrl = documentUrl
  }

  // Audit previews supply their own zones. Map exports resolve the saved linked or standalone zones.
  async render(project: Project, floorId: string, options: ExportPdfStyleOptions, frame?: ProjectFrame, zones?: ZoneOverlay[]) {
    const overlays = !zones && this.documentUrl === './index.html' && !options.hideZones
      ? await loadMapZoneOverlays(project, floorId) : undefined
    return this.renderScene(project, floorId, options, frame, zones ?? overlays?.zones, overlays?.zoneIds)
  }

  private renderScene(project: Project, floorId: string, options: ExportPdfStyleOptions, frame?: ProjectFrame, zones?: ZoneOverlay[], zoneIds?: string[]) {
    if (this.cancel) return Promise.reject(new Error('Wait for the current floor render to finish.'))
    const iframe = this.iframe ?? document.createElement('iframe')
    const initial = !this.iframe
    return new Promise<{ image: Blob; frame: ProjectFrame }>((resolve, reject) => {
      const origin = window.location.origin
      const id = crypto.randomUUID()
      const finish = (result: { image: Blob; frame: ProjectFrame } | Error) => {
        window.removeEventListener('message', receive)
        window.clearTimeout(timeout)
        this.cancel = null
        if (result instanceof Error) reject(result)
        else resolve(result)
      }
      const request: FloorRenderRequest = { id, project, floorId, options, frame, zones, zoneIds }
      const send = () => iframe.contentWindow?.postMessage({ type: 'layout-preview-render', ...request }, origin)
      const receive = (event: MessageEvent) => {
        if (event.source !== iframe.contentWindow || event.origin !== origin) return
        if (event.data?.type === 'layout-preview-ready' && initial) send()
        if (event.data?.type !== 'layout-preview-result' || event.data.id !== id) return
        const { image, frame: resultFrame } = event.data
        if (image instanceof Blob && image.type === 'image/svg+xml' && resultFrame &&
            [resultFrame.x, resultFrame.y, resultFrame.zoom].every(Number.isFinite) && resultFrame.zoom > 0) {
          finish({ image, frame: resultFrame })
        } else finish(new Error('The floor could not be rendered.'))
      }
      const timeout = window.setTimeout(() => {
        finish(new Error('The floor renderer timed out.'))
        this.close()
      }, 8000 + project.floors.length * 500)
      this.cancel = () => finish(new Error('The floor renderer was closed.'))
      window.addEventListener('message', receive)
      if (initial) {
        this.iframe = iframe
        iframe.src = `${this.documentUrl}?floor-preview=1`
        iframe.title = 'Floor preview renderer'
        iframe.tabIndex = -1
        iframe.inert = true
        iframe.setAttribute('aria-hidden', 'true')
        iframe.className = 'audit-floor-render-frame'
        const { width, height } = floorViewport
        iframe.style.cssText = `position:fixed;left:-${width + 100}px;top:0;width:${width}px;height:${height}px;border:0;pointer-events:none`
        document.body.append(iframe)
      } else send()
    })
  }

  close() {
    this.cancel?.()
    this.iframe?.remove()
    this.iframe = null
  }
}
