export const floorViewport = { width: 1000, height: 750 } as const

export type FloorBounds = { x: number; y: number; width: number; height: number }
export type ProjectFrame = { x: number; y: number; zoom: number }

export function fitProjectFrame(bounds: readonly FloorBounds[]): ProjectFrame {
  const { width, height } = floorViewport
  if (!bounds.length) return { x: width / 2, y: height / 2, zoom: 20 }
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity
  for (const box of bounds) {
    minX = Math.min(minX, box.x)
    minY = Math.min(minY, box.y)
    maxX = Math.max(maxX, box.x + box.width)
    maxY = Math.max(maxY, box.y + box.height)
  }
  // Allow for strokes and text halos outside getBBox(), plus a common outer margin.
  const zoom = Math.min(40, (width - 48) / (maxX - minX + 4), (height - 48) / (maxY - minY + 4))
  return { x: width / 2 - (minX + (maxX - minX) / 2) * zoom, y: height / 2 - (minY + (maxY - minY) / 2) * zoom, zoom }
}

export function frameFloorScene(svg: SVGSVGElement, frame: ProjectFrame, showGrid: boolean) {
  const { width, height } = floorViewport
  svg.setAttribute('width', String(width))
  svg.setAttribute('height', String(height))
  svg.setAttribute('viewBox', `0 0 ${width} ${height}`)
  svg.setAttribute('preserveAspectRatio', 'xMidYMid meet')
  const scene = svg.querySelector<SVGGElement>(':scope > g')
  if (!scene) throw new Error('The floor scene is missing.')
  scene.setAttribute('transform', `translate(${frame.x},${frame.y}) scale(${frame.zoom})`)

  // Workspace's grid only spans its interactive camera viewport; rebuild it on the clone.
  const lines = Array.from(scene.querySelectorAll<SVGLineElement>(':scope > line[stroke="#a8c8ee"][shape-rendering="crispEdges"]'))
  const template = lines[0]
  if (!showGrid || !template) return
  const minX = -frame.x / frame.zoom, minY = -frame.y / frame.zoom
  const maxX = minX + width / frame.zoom, maxY = minY + height / frame.zoom
  // At subpixel grid spacing use an integer multiple of the existing world grid.
  const step = Math.max(1, Math.ceil(1 / frame.zoom))
  const grid = svg.ownerDocument.createDocumentFragment()
  const addLine = (x1: number, y1: number, x2: number, y2: number) => {
    const line = template.cloneNode() as SVGLineElement
    for (const [key, value] of Object.entries({ x1, y1, x2, y2 })) line.setAttribute(key, String(value))
    grid.append(line)
  }
  const startX = Math.ceil(minX / step), startY = Math.ceil(minY / step)
  const columnCount = Math.min(width + 1, Math.floor(maxX / step) - startX + 1)
  const rowCount = Math.min(height + 1, Math.floor(maxY / step) - startY + 1)
  for (let i = 0; i < columnCount; i++) addLine((startX + i) * step, minY, (startX + i) * step, maxY)
  for (let i = 0; i < rowCount; i++) addLine(minX, (startY + i) * step, maxX, (startY + i) * step)
  scene.insertBefore(grid, template)
  for (const line of lines) line.remove()
}
