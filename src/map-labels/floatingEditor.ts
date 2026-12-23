export interface EditorAnchor { minX: number; minY: number; maxX: number; maxY: number }
export interface EditorPlacement { side: 'above' | 'below' | 'left' | 'right' | 'edge'; left: number; top: number; pointer: number }

const MARGIN = 10
const FLOOR_BAR = 78
const VIEW_CONTROLS = 72

const clamp = (value: number, low: number, high: number) => Math.min(Math.max(value, low), Math.max(low, high))

// Places the object editor (all screen pixels) next to the object without covering it: above, then below, then
// beside. It stays inside the canvas and clear of the floor selector and view controls. When the object fills the
// canvas it moves to whichever end is farther from the object's center.
export function placeFloatingEditor(anchor: EditorAnchor, editor: { width: number; height: number },
  stage: { width: number; height: number }, previous?: EditorPlacement['side']): EditorPlacement {
  const centerX = (anchor.minX + anchor.maxX) / 2
  const centerY = (anchor.minY + anchor.maxY) / 2
  const bottom = stage.height - FLOOR_BAR
  const maxLeft = stage.width - editor.width - MARGIN
  const wide = stage.width > 720
  const place = (side: EditorPlacement['side']): EditorPlacement | null => {
    if (side === 'above' || side === 'below') {
      const top = side === 'above' ? anchor.minY - editor.height - MARGIN : anchor.maxY + MARGIN
      if (top < MARGIN || top + editor.height > bottom || centerX < 0 || centerX > stage.width) return null
      const overControls = wide && top + editor.height > stage.height - 220
      const left = clamp(centerX - editor.width / 2, MARGIN, overControls ? maxLeft - VIEW_CONTROLS : maxLeft)
      return { side, left, top, pointer: clamp(centerX - left, 22, editor.width - 22) }
    }
    const left = side === 'left' ? anchor.minX - editor.width - MARGIN : anchor.maxX + MARGIN
    if (left < MARGIN || left > maxLeft - (wide ? VIEW_CONTROLS : 0)) return null
    const top = clamp(centerY - editor.height / 2, MARGIN, bottom - editor.height)
    return { side, left, top, pointer: clamp(centerY - top, 22, editor.height - 22) }
  }
  const order: EditorPlacement['side'][] = ['above', 'below', 'right', 'left']
  // Growing or shrinking an object must not make the editor jump from side to side while there is still room.
  if (previous && previous !== 'edge') order.unshift(previous)
  for (const side of order) {
    const placement = place(side)
    if (placement) return placement
  }
  const top = centerY > bottom / 2 ? MARGIN : bottom - editor.height
  return { side: 'edge', left: clamp((stage.width - editor.width) / 2, MARGIN, maxLeft), top: Math.max(MARGIN, top), pointer: editor.width / 2 }
}
