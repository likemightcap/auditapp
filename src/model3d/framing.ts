import {
  bounds, clip, edges, minus, point, rect, scale, sub, unit, z,
  type Mesh, type Plane, type Point, type Shape,
} from './geometry.ts'
import type { Assembly } from './construction.ts'

export const LUMBER = 0.125
export const BOARD = 0.045
const inch = 1 / 12

// Plan-view strips for repeated members. `alongX` members run left to right and are spaced front to back.
export function strips(shape: Shape, alongX: boolean, spacing: number): Shape {
  const { x, y, X, Y } = bounds(shape)
  const from = alongX ? y : x, to = alongX ? Y : X
  const count = Math.min(240, Math.floor((to - from - LUMBER) / spacing))
  const rows: Shape = []
  const add = (at: number) => rows.push(...(alongX ? rect(x - 1, at, X + 1, at + LUMBER) : rect(at, y - 1, at + LUMBER, Y + 1)))
  for (let i = 0; i <= count; i++) add(from + i * spacing)
  if (to - from - LUMBER - count * spacing > 0.3) add(to - LUMBER)
  return rows
}

export const spansX = (shape: Shape) => {
  const { w, d } = bounds(shape)
  return w <= d
}

export const framingName = (assembly: Assembly) => `${assembly.title} framing · ${assembly.framingText}`
export const insulationName = (assembly: Assembly) => `${assembly.title} insulation · ${assembly.insulationText}`

// Fills one cavity with members and insulation. `plane` is the inside face of the members.
export function cavity(mesh: Mesh, layer: string, shape: Shape, plane: Plane, alongX: boolean, assembly: Assembly,
  depth: number, insulated: Shape = shape, headroom = 0) {
  if (!shape.length) return
  const members = strips(shape, alongX, assembly.spacingIn * inch)
  const at = (offset: number) => (x: number, y: number): [number, number, number] => [x, y, plane(x, y) + offset]
  mesh.group(layer, framingName(assembly)).plate('Lumber', clip(shape, members), at(0), z(depth))
  const fill = assembly.insulation
  if (!fill || !insulated.length) return
  const thick = fill.thicknessIn * inch
  // A batt that is nominally thicker than its cavity is fitted to it; loose fill and deep layers cover the members.
  const over = thick - depth
  const covers = over > inch && headroom > 0
  mesh.group(layer, insulationName(assembly))
    .plate(fill.material, minus(insulated, members), at(0.004), z(Math.max(0.02, covers ? depth - 0.004 : Math.min(thick, depth) - 0.02)))
  if (covers) mesh.plate(fill.material, insulated, at(depth + 0.004), z(Math.min(over, headroom)))
}

// A closed board just inside each edge, so section cuts always find both of its faces.
export function rim(mesh: Mesh, material: 'Fascia' | 'Chalk' | 'Lumber', shape: Shape, plane: Plane, height: number, thick = LUMBER) {
  edges(shape, (a, b) => {
    const from = point(a, plane(...a)), along = sub(point(b, plane(...b)), from)
    const flat = unit([along[0], along[1], 0])
    mesh.box(material, from, along, z(height), scale([-flat[1], flat[0], 0], thick))
  })
}

// Webs and top chords for one side of a gable, standing on the attic floor at each truss position.
export function trussWebs(mesh: Mesh, layer: string, name: string, shape: Shape, alongX: boolean, spacing: number,
  base: number, roof: Plane) {
  mesh.group(layer, name)
  const along = alongX ? 1 : 0
  for (const [ring] of strips(shape, alongX, spacing)) {
    const s = (Math.min(...ring.map((p) => p[along])) + Math.max(...ring.map((p) => p[along]))) / 2
    const cuts: number[] = []
    edges(shape, (a, b) => {
      if (a[along] > s !== b[along] > s)
        cuts.push(a[1 - along] + ((b[1 - along] - a[1 - along]) * (s - a[along])) / (b[along] - a[along]))
    })
    cuts.sort((a, b) => a - b)
    for (let i = 1; i < cuts.length; i += 2) {
      const at = (v: number): Point => (alongX ? [v, s] : [s, v])
      let low = cuts[i - 1], high = cuts[i]
      if (roof(...at(low)) > roof(...at(high))) [low, high] = [high, low]
      const mix = (t: number) => at(low + (high - low) * t)
      const top = (t: number) => Math.max(base + 0.1, roof(...mix(t)) - 0.16)
      if (Math.abs(high - low) < 2 || top(1) - base < 1) continue
      const chord = (a: number, h: number, b: number, H: number) => mesh.beam('Lumber', point(mix(a), h), point(mix(b), H), LUMBER, 0.29)
      chord(0, top(0), 1, top(1))
      chord(1, base, 1, top(1))
      chord(0.62, base + 0.1, 0.36, top(0.36))
      chord(0.62, base + 0.1, 0.97, top(0.97))
    }
  }
}

