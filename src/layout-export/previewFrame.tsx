import { ZoneMarker } from '../hvac-zones/ZoneMarker'
import { flushSync } from 'react-dom'
import { createRoot } from 'react-dom/client'
import { Workspace } from '../components/Workspace'
import { WALL_STROKE_WIDTH } from '../shared/planInk'
import { applyExportStyleToSvgClone } from '../components/LeftToolbar'
import type { ExportPdfStyleOptions } from '../components/ExportPdfModal'
import { EditorProvider } from '../state/EditorContext'
import { parseLayoutProject } from '../layout/layoutDocument'
import { fitProjectFrame, floorViewport, frameFloorScene, type FloorBounds } from './projectFrame'
import type { FloorRenderRequest } from './renderClient'
import { zoneOverlayMarkup } from '../domain/hvac/zones'
import floorScene from '../shared/floorScene.css?inline'
import '../index.css'

const boundsStyle: ExportPdfStyleOptions = {
  themePreset: 'standard', hueColor: null, hideGrid: true, hideLabels: false,
  hideLinearFeetMarkers: false, hideUtilities: false, hideZones: true,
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
    const { id, project: input, floorId, options, frame: inputFrame, zones, zoneIds } = event.data as FloorRenderRequest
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
          // Measure labels at the size and in the kind of font the saved image uses, on every page that renders a plan.
          const sizes = document.createElementNS('http://www.w3.org/2000/svg', 'style')
          sizes.textContent = floorScene
          rendered.prepend(sizes)
          rendered.style.fontFamily = 'Arial, sans-serif'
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
      // Labels moved outside small rectangles are labels too: hide their boxes and leader lines with the text.
      if (options.hideLabels) clone.querySelectorAll('.rect-outside-labels').forEach(node => node.remove())
      if (zones?.length && !options.hideZones) {
        const scene = clone.querySelector<SVGGElement>(':scope > g')
        const zoom = frame.zoom
        const layer = (parts: 'lines' | 'badges', inset: number) => {
          const markup = zoneOverlayMarkup(zones, zoom, { idPrefix: `zone-export-${parts}`, inset, width: 3, radius: 11, parts })
          const parsed = new DOMParser().parseFromString(`<svg xmlns="http://www.w3.org/2000/svg">${markup}</svg>`, 'image/svg+xml')
          if (parsed.querySelector('parsererror')) return null
          const group = document.createElementNS('http://www.w3.org/2000/svg', 'g')
          group.setAttribute('pointer-events', 'none')
          group.append(...Array.from(parsed.documentElement.childNodes, node => document.importNode(node, true)))
          return group
        }
        // Outlines start just inside the wall line.
        const inset = (WALL_STROKE_WIDTH / 2) * zoom + 3
        const lines = layer('lines', inset), badges = layer('badges', inset)
        if (scene && lines) {
          // Outlines sit above the rectangles and under windows, doors and labels; badges sit above everything.
          const firstOpening = Array.from(scene.querySelectorAll(':scope > .map-entity')).find(node => !node.classList.contains('map-entity-rectangle'))
          const labels = scene.querySelector(':scope > .map-labels-layer')
          scene.insertBefore(lines, firstOpening ?? labels ?? null)
        }
        if (scene && badges) scene.append(badges)
      }
      if (zoneIds?.length && !options.hideZones && !options.hideUtilities) {
        const zoom = frame.zoom
        const markers = project.floors.find(floor => floor.id === floorId)?.entities.map(marker => {
          if (marker.type !== 'heater' && marker.type !== 'condenser') return null
          const number = zoneIds.findIndex(id => id === marker.metadata.hvacZoneId) + 1
          return number ? <ZoneMarker key={marker.id} marker={marker} number={number} zoom={zoom} /> : null
        })
        // The scene is already cloned. Reuse its offscreen root for the same SVG markers as the editor.
        flushSync(() => react.render(<svg><g>{markers}</g></svg>))
        const badges = host.querySelector('svg > g')
        if (badges) clone.querySelector(':scope > g')?.append(badges.cloneNode(true))
      }
      await inlineImages(clone)
      const style = document.createElementNS('http://www.w3.org/2000/svg', 'style')
      // The saved SVG has no editor parent, including when opened offline.
      clone.dataset.planTheme = options.themePreset
      style.textContent = Array.from(document.styleSheets).flatMap(sheet => Array.from(sheet.cssRules, rule => rule.cssText)).join('\n') + '\n' + floorScene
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
