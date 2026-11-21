import { flushSync } from 'react-dom'
import { createRoot } from 'react-dom/client'
import { Workspace } from '../components/Workspace'
import { applyExportStyleToSvgClone } from '../components/LeftToolbar'
import type { ExportPdfStyleOptions } from '../components/ExportPdfModal'
import { EditorProvider } from '../state/EditorContext'
import { parseLayoutProject } from '../layout/layoutDocument'
import { fitProjectFrame, floorViewport, frameFloorScene, type FloorBounds } from './projectFrame'
import type { FloorRenderRequest } from './renderClient'
import '../index.css'

const boundsStyle: ExportPdfStyleOptions = {
  themePreset: 'standard', hueColor: null, hideGrid: true, hideLabels: false,
  hideLinearFeetMarkers: false, hideUtilities: false,
}

async function inlineImages(svg: SVGSVGElement) {
  const assets = new Map<string, Promise<string>>()
  await Promise.all(Array.from(svg.querySelectorAll('image'), async image => {
    const href = image.getAttribute('href')
    if (!href || href.startsWith('data:')) return
    const url = new URL(href, window.location.href)
    if (url.origin !== window.location.origin) throw new Error('Preview images must be local.')
    let asset = assets.get(url.href)
    if (!asset) {
      asset = (async () => {
        const response = await fetch(url)
        if (!response.ok) throw new Error('A floor symbol could not be loaded.')
        const blob = await response.blob()
        return new Promise<string>((resolve, reject) => {
          const reader = new FileReader()
          reader.onload = () => typeof reader.result === 'string' ? resolve(reader.result) : reject(new Error('Invalid symbol image.'))
          reader.onerror = () => reject(new Error('A floor symbol could not be read.'))
          reader.readAsDataURL(blob)
        })
      })()
      assets.set(url.href, asset)
    }
    image.setAttribute('href', await asset)
  }))
}

export function startPreviewFrame(host: HTMLElement) {
  const origin = window.location.origin
  const { width, height } = floorViewport
  host.style.cssText = `display:flex;width:${width}px;height:${height}px;overflow:hidden`
  window.addEventListener('message', async (event: MessageEvent) => {
    if (event.source !== window.parent || event.origin !== origin || event.data?.type !== 'layout-preview-render') return
    const { id, project: input, floorId, options, frame: inputFrame } = event.data as FloorRenderRequest
    if (typeof id !== 'string' || typeof floorId !== 'string') return
    const react = createRoot(host)
    let clone: SVGSVGElement | null = null
    let image: Blob | null = null
    let frame = inputFrame
    try {
      const project = parseLayoutProject(input)
      if (!project.floors.some(floor => floor.id === floorId)) throw new Error('The saved floor is missing.')
      const mount = (activeFloorId: string) => {
        flushSync(() => react.render(<EditorProvider key={activeFloorId} initialProject={{ ...project, activeFloorId }}><Workspace /></EditorProvider>))
        const source = host.querySelector<SVGSVGElement>('svg.workspace')
        if (!source) throw new Error('The floor scene did not mount.')
        return source.cloneNode(true) as SVGSVGElement
      }
      if (!frame) {
        const bounds: FloorBounds[] = []
        for (const floor of project.floors) {
          if (!floor.entities.length && !floor.wallSegments.length && !floor.wallPoints.length) continue
          const rendered = mount(floor.id)
          if (floor.id === floorId) clone = rendered.cloneNode(true) as SVGSVGElement
          applyExportStyleToSvgClone(rendered, boundsStyle)
          const scene = rendered.querySelector<SVGGElement>(':scope > g')
          if (!scene) throw new Error('The floor scene is missing.')
          document.body.append(rendered)
          try {
            await document.fonts.ready
            const box = scene.getBBox()
            if (box.width || box.height) bounds.push(box)
          } finally {
            rendered.remove()
          }
        }
        frame = fitProjectFrame(bounds)
      }
      clone ??= mount(floorId)
      clone.setAttribute('xmlns:xlink', 'http://www.w3.org/1999/xlink')
      frameFloorScene(clone, frame, !options.hideGrid)
      applyExportStyleToSvgClone(clone, options)
      await inlineImages(clone)
      const style = document.createElementNS('http://www.w3.org/2000/svg', 'style')
      // Serialize the existing scene CSS, as the PDF preview does.
      style.textContent = Array.from(document.styleSheets).flatMap(sheet => Array.from(sheet.cssRules, rule => rule.cssText)).join('\n')
      clone.prepend(style)
      image = new Blob([new XMLSerializer().serializeToString(clone)], { type: 'image/svg+xml' })
    } catch (error) {
      console.warn('Unable to render saved floor preview.', error)
    } finally {
      clone?.remove()
      react.unmount()
    }
    window.parent.postMessage({ type: 'layout-preview-result', id, image, frame }, origin)
  })
  window.parent.postMessage({ type: 'layout-preview-ready' }, origin)
}
