import earcut from 'earcut'
import { union, difference, intersection } from 'polyclip-ts'

// Work in Home Layout coordinates (feet, plan x/y and height). Convert to
// right-handed, metre-based, Y-up coordinates only when writing glTF.
export type Point = [number, number]
export type Ring = Point[]
export type Shape = Ring[][]
export type Vector = [number, number, number]
export type Plane = (x: number, y: number) => number
export type Triangle = [Vector, Vector, Vector]
export const eps = 1e-5
export const add = (a: Vector, b: Vector): Vector => [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
export const scale = (a: Vector, n: number): Vector => [a[0] * n, a[1] * n, a[2] * n]
export const sub = (a: Vector, b: Vector) => add(a, scale(b, -1))
export const cross = (a: Vector, b: Vector): Vector => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
]
export const unit = (a: Vector) => scale(a, 1 / (Math.hypot(...a) || 1))
export const z = (h: number): Vector => [0, 0, h]
export const point = ([x, y]: Point, h: number): Vector => [x, y, h]
export function polygon(r: Ring): Shape {
  return r.length < 3 ? [] : [[r]]
}
export const rect = (x: number, y: number, x1: number, y1: number) =>
  polygon([
    [x, y],
    [x1, y],
    [x1, y1],
    [x, y1],
  ])
export const merge = (...ps: Shape[]): Shape => {
  const shapes = ps.filter((p) => p.length)
  return shapes.length ? union(shapes[0], ...shapes.slice(1)) : []
}
export const clip = (a: Shape, b: Shape): Shape => (a.length && b.length ? intersection(a, b) : [])
export const minus = (a: Shape, ...bs: Shape[]): Shape =>
  a.length && bs.some((b) => b.length) ? difference(a, ...bs.filter((b) => b.length)) : a
export function area(p: Shape) {
  return p.reduce(
    (sum, rings) =>
      sum +
      rings.reduce(
        (s, r, i) =>
          s +
          ((i ? -1 : 1) *
            Math.abs(
              r.reduce((a, [x, y], j) => {
                const [x2, y2] = r[(j + 1) % r.length]
                return a + x * y2 - y * x2
              }, 0),
            )) /
            2,
        0,
      ),
    0,
  )
}
export function bounds(p: Shape) {
  let x = Infinity,
    y = Infinity,
    X = -Infinity,
    Y = -Infinity
  for (const [u, v] of p.flat(2)) {
    x = Math.min(x, u)
    X = Math.max(X, u)
    y = Math.min(y, v)
    Y = Math.max(Y, v)
  }
  return { x, y, X, Y, w: X - x, d: Y - y, cx: (x + X) / 2, cy: (y + Y) / 2 }
}
export function edges(shape: Shape, fn: (p: Point, q: Point) => void) {
  for (const ring of shape.flat())
    ring.forEach((a, i) => {
      const b = ring[(i + 1) % ring.length]
      if (Math.hypot(a[0] - b[0], a[1] - b[1]) > eps) fn(a, b)
    })
}
export function contains(shape: Shape, x: number, y: number) {
  return shape.some((rings) =>
    rings.reduce((inside, ring) => {
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const [a, b] = ring[i],
          [c, d] = ring[j]
        if (b > y !== d > y && x < ((c - a) * (y - b)) / (d - b) + a) inside = !inside
      }
      return inside
    }, false),
  )
}
// Clip a bounding rectangle to the positive half of an affine height difference.
export function positive(shape: Shape, value: Plane) {
  if (!shape.length) return []
  const { x, y, X, Y } = bounds(shape),
    points: Ring = []
  edges(rect(x - 1, y - 1, X + 1, Y + 1), (p, q) => {
    const a = value(...p),
      b = value(...q)
    if (a >= 0) points.push(p)
    if (a >= 0 !== b >= 0)
      points.push([p[0] + ((q[0] - p[0]) * a) / (a - b), p[1] + ((q[1] - p[1]) * a) / (a - b)])
  })
  return clip(shape, polygon(points))
}
// Cut lines at the shape perimeter and at holes (windows and skylights).
export function courses(
  shape: Shape,
  vertical: boolean,
  spacing: number,
  emit: (a: Point, b: Point) => void,
) {
  const { x, y, X, Y } = bounds(shape),
    k = vertical ? 0 : 1
  const lo = vertical ? x : y,
    hi = vertical ? X : Y
  for (
    let s = lo + Math.max(spacing, (hi - lo) / 150);
    s < hi - 0.025;
    s += Math.max(spacing, (hi - lo) / 150)
  ) {
    const cuts: number[] = []
    edges(shape, (a, b) => {
      if (a[k] > s !== b[k] > s) cuts.push(a[1 - k] + ((b[1 - k] - a[1 - k]) * (s - a[k])) / (b[k] - a[k]))
    })
    cuts.sort((a, b) => a - b)
    for (let i = 1; i < cuts.length; i += 2)
      if (cuts[i] - cuts[i - 1] > 0.03) {
        const at = (v: number): Point => (vertical ? [s, v] : [v, s])
        emit(at(cuts[i - 1]), at(cuts[i]))
      }
  }
}

export const colors = {
  Chalk: 'ecdfd0',
  Limewash: 'f6f1e8',
  Reveal: 'd3c3b0',
  Fascia: 'fdf8ee',
  Shingle: '4e4e50',
  Verge: '3f3e3c',
  Spruce: 'b28152',
  Larch: 'c99762',
  Ash: 'e2c297',
  Oak: 'c98a4b',
  Walnut: '88502e',
  Floor: 'd6a876',
  Frame: 'fffdf5',
  Steel: '687c8a',
  Fiberglass: '386b62',
  Aluminum: 'c5cfd4',
  Access: '9c4683',
  Glass: '5d7f8d',
  Screen: '7bafae',
  Rooflight: '72b2c5',
  Brass: 'eaca83',
  Concrete: 'b3aca0',
  Footing: '968f84',
  Gravel: 'a39c8e',
  Stone: 'cdc1b4',
  Garage: 'c4bdb2',
  Drywall: 'f4efe6',
  Sheathing: 'c39f70',
  Lumber: 'd9a968',
  Batt: 'f2a9b8',
  Blown: 'f6d9dc',
  Cellulose: 'a8a196',
  SprayFoam: 'eedd9c',
  RigidFoam: '8fc4dc',
  MineralWool: 'b3a47c',
  OuterWall: 'f3c880',
  ToGarage: 'd75a36',
  ToCrawl: '248f89',
  ToGround: '9e8862',
  Cantilever: 'b2527c',
  ToAttic: 'ef943a',
  ToAtticWall: 'bd7256',
  Vault: 'e5984b',
  BoundaryGlass: '3382aa',
  BoundaryDoor: '9e552c',
  Outline: '49382d',
}
export type Material = keyof typeof colors
type Batch = { layer: string; name: string; mat: Material; faces: Triangle[] }
type Transform = (x: number, y: number) => Vector
export class Mesh {
  batches = new Map<string, Batch>()
  layer = ''
  name = ''
  group(layer: string, name: string) {
    this.layer = layer
    this.name = name
    return this
  }
  tri(mat: Material, a: Vector, b: Vector, c: Vector) {
    const key = [this.layer, this.name, mat].join('|')
    let batch = this.batches.get(key)
    if (!batch) {
      batch = { layer: this.layer, name: this.name, mat, faces: [] }
      this.batches.set(key, batch)
    }
    batch.faces.push([a, b, c])
  }
  quad(m: Material, a: Vector, b: Vector, c: Vector, d: Vector) {
    this.tri(m, a, b, c)
    this.tri(m, a, c, d)
  }
  // Local basis has an outward-facing normal. Extrude along its positive direction.
  plate(mat: Material, p: Shape, at: Transform, depth?: Vector, trim = mat, back = mat, reverse = false) {
    for (const rings of p) {
      const pts = rings.flat().map((t) => at(...t))
      let offset = 0
      const cuts = rings.slice(0, -1).map((r) => (offset += r.length))
      const ids = earcut(rings.flat(2), cuts)
      for (let i = 0; i < ids.length; i += 3) {
        const a = pts[ids[i]],
          b = pts[ids[i + 1]],
          c = pts[ids[i + 2]]
        if (depth) {
          this.tri(mat, add(a, depth), add(b, depth), add(c, depth))
          this.tri(back, a, c, b)
        } else this.tri(mat, a, reverse ? c : b, reverse ? b : c)
      }
      if (depth)
        edges([rings], (p, q) => {
          const a = at(...p),
            b = at(...q)
          this.quad(trim, a, b, add(b, depth), add(a, depth))
        })
    }
  }
  slab(mat: Material, p: Shape, lo: number, hi: number, edge = mat, back = mat) {
    this.plate(mat, p, (x, y) => [x, y, lo], z(hi - lo), edge, back)
  }
  box(m: Material, o: Vector, a: Vector, b: Vector, c: Vector) {
    const r = add(o, a),
      s = add(r, b),
      t = add(o, b)
    const A = add(o, c),
      B = add(r, c),
      C = add(s, c),
      D = add(t, c)
    this.quad(m, o, t, s, r)
    this.quad(m, A, B, C, D)
    this.quad(m, o, r, B, A)
    this.quad(m, r, s, C, B)
    this.quad(m, s, t, D, C)
    this.quad(m, t, o, A, D)
  }
  beam(m: Material, a: Vector, b: Vector, w: number, h = w) {
    const u = sub(b, a),
      v = scale(unit(cross(u, Math.abs(unit(u)[2]) > 0.99 ? [1, 0, 0] : z(1))), w)
    const n = scale(unit(cross(u, v)), h)
    this.box(m, sub(a, scale(add(v, n), 0.5)), u, v, n)
  }
}
