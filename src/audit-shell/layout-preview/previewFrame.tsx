import { flushSync } from 'react-dom'
import { createRoot } from 'react-dom/client'
import { Workspace } from '../../components/Workspace'
import { applyExportStyleToSvgClone } from '../../components/LeftToolbar'
import { EditorProvider } from '../../state/EditorContext'
import { parseLayoutProject } from '../../layout/layoutDocument'
import { previewStyle } from './previewRenderer'
import '../../index.css'

const width = 1000
const height = 750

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
  host.style.cssText = `display:flex;width:${width}px;height:${height}px;overflow:hidden`
  window.addEventListener('message', async (event: MessageEvent) => {
    if (event.source !== window.parent || event.origin !== origin || event.data?.type !== 'layout-preview-render') return
    const { id, project: input, floorId } = event.data
    if (typeof id !== 'string' || typeof floorId !== 'string') return
    const react = createRoot(host)
    let clone: SVGSVGElement | null = null
    let image: Blob | null = null
    try {
      const project = parseLayoutProject(input)
      if (!project.floors.some(floor => floor.id === floorId)) throw new Error('The saved floor is missing.')
      flushSync(() => react.render(<EditorProvider initialProject={{ ...project, activeFloorId: floorId }}><Workspace /></EditorProvider>))
      await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))
      const source = host.querySelector<SVGSVGElement>('svg.workspace')
      if (!source) throw new Error('The floor scene did not mount.')
      clone = source.cloneNode(true) as SVGSVGElement
      applyExportStyleToSvgClone(clone, previewStyle)
      clone.setAttribute('width', String(width))
      clone.setAttribute('height', String(height))
      clone.setAttribute('viewBox', `0 0 ${width} ${height}`)
      clone.setAttribute('preserveAspectRatio', 'xMidYMid meet')
      const scene = clone.querySelector<SVGGElement>(':scope > g')
      if (!scene) throw new Error('The floor scene is missing.')
      document.body.append(clone)
      const box = scene.getBBox()
      const zoom = Math.min(width / Math.max(1, box.width + 8), height / Math.max(1, box.height + 8), 40)
      scene.setAttribute('transform', `translate(${width / 2 - (box.x + box.width / 2) * zoom},${height / 2 - (box.y + box.height / 2) * zoom}) scale(${zoom})`)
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
    window.parent.postMessage({ type: 'layout-preview-result', id, image }, origin)
  })
  window.parent.postMessage({ type: 'layout-preview-ready' }, origin)
}
