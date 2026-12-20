import { clip, rect, type Mesh } from './geometry.ts'
import type { Cell } from './plan.ts'
import { isStair, stairNames } from '../utils/paths.ts'

// Access symbols describe a footprint, not a structural opening or an area deduction.
export function accessFeatures(house: Mesh, cells: Cell[]) {
  for (const floor of new Set(cells.map((c) => c.floor))) {
    for (const e of floor.entities) {
      if (!isStair(e.type)) continue
      const { x, y, width: w, height: h } = e
      const c = cells.find(
        (c) => c.floor === floor && clip(c.shape, rect(x - 0.04, y - 0.04, x + 0.04, y + 0.04)).length,
      )
      if (!c) continue
      const top = c.height(x, y) - 0.12
      const mesh = house.group(c.layer, stairNames[e.type])
      const horizontal = w > h
      const run = Math.max(w, h)
      const strip = (a: number, b: number) =>
        horizontal
          ? rect(x - w / 2 + a, y - h / 2, x - w / 2 + b, y + h / 2)
          : rect(x - w / 2, y - h / 2 + a, x + w / 2, y - h / 2 + b)
      if (e.type === 'stairs') {
        const n = Math.min(30, Math.max(3, Math.round(run * 1.3)))
        for (let i = 0; i < n; i++) {
          const z = top - ((i + 1) * (top - c.base)) / (n + 1)
          mesh.slab('Oak', strip((i * run) / n, ((i + 1) * run) / n), z - 0.1, z)
        }
      } else {
        const z = c.role === 'attic' ? c.base + 0.15 : top
        mesh.slab('Frame', strip(0, run), z - 0.1, z)
        mesh.slab('Oak', rect(x - w * 0.45, y - h * 0.45, x + w * 0.45, y + h * 0.45), z - 0.12, z + 0.02)
        if (e.type === 'atticStairs')
          for (let i = 1; i < 6; i++)
            mesh.slab('Frame', strip((i * run) / 6, (i * run) / 6 + 0.06), z - 0.14, z + 0.04)
      }
    }
  }
}
