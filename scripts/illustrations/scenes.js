// Units are feet. Each scene shows the one feature that identifies the choice.
const OC = 1.333, STUD = 0.125
const white = '#f4f3f0', cream = '#efe6d8'
const plain = (m, color, extra = {}) => m('', { color, ...extra })
const steel = m => plain(m, '#c5cacd', { metalness: 0.35, roughness: 0.42 })
const copper = m => plain(m, '#c77b45', { metalness: 0.55, roughness: 0.35 })
const glass = m => plain(m, '#9fcbd6', { metalness: 0.15, roughness: 0.12 })
const dark = m => plain(m, '#23282c', { roughness: 0.6 })
const wood = m => m('wood', { repeat: 2, repeatY: 1 })

function rafters(k, { span, rise, base, depth, from, to, side = 0, roof = true, batts = false }) {
  const m = k.material, length = Math.hypot(span, rise), angle = Math.atan2(rise, span)
  for (const s of side ? [side] : [-1, 1]) {
    const g = k.group(s * span / 2, base + rise / 2, 0, [0, 0, -s * angle])
    for (let z = from; z <= to + 0.01; z += OC) g.box(length + 0.5, depth, STUD, wood(m), 0, 0, z)
    if (batts) for (let z = from; z < to - 0.1; z += OC)
      g.soft(length - 0.15, depth * 0.86, OC - STUD - 0.02, m('batt', { repeat: 3, repeatY: 1 }), 0, -0.02, z + OC / 2, [0, 0, 0], { seed: z + 9, bulge: 0.1 })
    if (roof) {
      g.box(length + 0.55, 0.05, to - from + 0.5, m('osb', { repeat: 2 }), 0, depth / 2 + 0.03, (from + to) / 2)
      g.box(length + 0.75, 0.05, to - from + 0.62, m('shingle', { repeat: 2.2, repeatY: 2.2 }), 0, depth / 2 + 0.085, (from + to) / 2, [0, 0, 0])
    }
  }
}
function joists(k, { width, from, to, depth, y, batts = true }) {
  const m = k.material
  for (let x = -width / 2; x <= width / 2 + 0.01; x += OC) {
    k.box(STUD, depth, to - from, wood(m), x, y, (from + to) / 2, [0, 0, 0])
    if (batts && x < width / 2 - 0.1) k.soft(OC - STUD - 0.02, depth * 0.95, to - from - 0.05, m('batt', { repeat: 1, repeatY: 3 }), x + OC / 2, y + 0.1, (from + to) / 2, [0, 0, 0], { seed: x + 11, bulge: 0.2, noise: 0.035 })
  }
}
function studs(k, { width, height, depth = 0.46, batts = true, z = 0, bottom = 0, from = -width / 2, insulation = 'batt' }) {
  const m = k.material
  for (const y of [bottom + STUD / 2, bottom + height - STUD / 2]) k.box(width, STUD, depth, wood(m), from + width / 2, y, z)
  for (let x = from; x <= from + width + 0.01; x += OC) {
    k.box(STUD, height - 0.2, depth, wood(m), x + (x === from ? STUD / 2 : 0), bottom + height / 2, z)
    if (batts && x < from + width - 0.2) k.soft(OC - STUD - 0.02, depth * 0.9, height - 0.28, m(insulation, { repeat: 1, repeatY: 3 }), x + OC / 2, bottom + height / 2, z + 0.02, [Math.PI / 2, 0, 0], { seed: x + 31, bulge: 0.12, noise: 0.02 })
  }
}
const attic = { size: [560, 350], light: [-4, 5, 10], sun: 2.9, ambient: 1.9, reach: 8 }
const outdoor = k => { k.box(7, 0.22, 4.6, k.material('concrete'), 0, -0.11, 0) }
function condenser(k, color) {
  const m = k.material
  outdoor(k)
  k.box(3.1, 3, 2.5, plain(m, color), 0, 1.6, 0)
  k.box(3.2, 0.12, 2.6, plain(m, '#8d9496'), 0, 3.14, 0)
  for (let i = 0; i < 17; i++) k.box(2.72, 0.045, 0.04, plain(m, '#5a6266'), 0, 0.42 + i * 0.15, 1.27)
  k.cylinder(1.12, 0.06, dark(m), 0, 3.22, 0)
  for (let i = 0; i < 6; i++) k.add(new k.T.TorusGeometry(0.2 + i * 0.18, 0.016, 8, 48), steel(m), 0, 3.29, 0, [Math.PI / 2, 0, 0])
  for (let i = 0; i < 4; i++) k.box(0.9, 0.02, 0.24, plain(m, '#70797c'), Math.cos(i * 1.57) * 0.55, 3.24, Math.sin(i * 1.57) * 0.55, [0.25, -i * 1.57, 0])
  k.tube([[1.55, 0.6, -0.6], [2.2, 0.55, -0.7], [2.5, 0.3, -1.6]], 0.075, plain(m, '#2d3236'))
  k.tube([[1.55, 0.9, -0.6], [2.3, 0.85, -0.7], [2.6, 0.4, -1.6]], 0.035, copper(m))
  k.box(0.7, 0.42, 0.03, plain(m, white), 0.85, 2.6, 1.3)
}
const equipment = { size: [480, 380], floor: 0, light: [-6, 9, 9], sun: 2.5, ambient: 2 }

export const scenes = {
  'attic-flat': { ...attic, camera: [0, 3.1, 12.4], target: [0, 1.75, 0], fov: 30, build(k) {
    joists(k, { width: 9.33, from: -4, to: 3.4, depth: 0.6, y: 0.3 })
    k.box(10.2, 0.06, 7.6, k.material('drywall'), 0, -0.04, -0.3)
    k.box(10.2, 0.62, 0.13, wood(k.material), 0, 0.3, 3.46)
    rafters(k, { span: 5.3, rise: 4.1, base: 0.55, depth: 0.5, from: -4, to: 2.7 })
    k.box(0.14, 0.75, 7.2, wood(k.material), 0, 4.55, -0.5)
    k.box(0.28, 3.7, 0.28, wood(k.material), 0, 2.3, -2.6)
    for (const x of [-2.4, 2.4]) k.box(0.18, 2.2, 0.28, wood(k.material), x, 1.6, -2.6)
    k.box(11, 6, 0.1, k.material('osb', { repeat: 2 }), 0, 2.6, -4.2)
  } },
  'attic-slope': { ...attic, camera: [-5.6, 2.2, 8.4], target: [1.5, 2.5, -1.2], fov: 33, light: [-9, 3, 9], bounce: 0xffffff, build(k) {
    const m = k.material
    rafters(k, { span: 8.6, rise: 5, base: 0.3, depth: 0.62, from: -4.93, to: 1.73, side: 1, batts: true })
    k.box(16, 0.1, 8, m('floorboard', { repeat: 2 }), 0, -0.1, -1.6)
    k.box(18, 10, 0.1, m('osb', { repeat: 3, repeatY: 2 }), 0, 3.4, -5.3)
    k.box(0.3, 5.4, 0.3, wood(m), 0.1, 2.6, 1.6)
  } },
  'attic-knee': { ...attic, camera: [-7.4, 3.4, 8.2], target: [-0.6, 1.95, -1.2], fov: 32, light: [-9, 6, 8], build(k) {
    const m = k.material
    const wall = k.group(-0.4, 0, 0, [0, -Math.PI / 2, 0])
    studs(wall, { width: 6.67, height: 3.4, depth: 0.46, from: -5 })
    k.box(16, 0.1, 8, m('floorboard', { repeat: 2.2 }), 0, -0.06, -1.6)
    rafters(k, { span: 10.6, rise: 6.4, base: 0.1, depth: 0.5, from: -4.93, to: 1.73, side: 1 })
    for (const child of k.root.children.slice(-1)) child.position.x -= 1
    k.box(20, 11, 0.1, m('osb', { repeat: 3, repeatY: 2 }), 0, 4, -5.3)
  } },
  'attic-vault': { ...attic, camera: [-3.2, 0.5, 10.4], target: [0.4, 3.3, 0], fov: 27, light: [-5, -1, 9], bounce: 0xffffff, build(k) {
    const m = k.material
    rafters(k, { span: 7, rise: 3.6, base: 1.6, depth: 0.7, from: -4.2, to: 1.13, batts: true })
    for (const s of [-1, 1]) {
      const g = k.group(s * 3.5, 3.4, 0, [0, 0, -s * Math.atan2(3.6, 7)])
      g.box(8, 0.06, 4.2, m('drywall'), 0, -0.4, -3.1)
      if (s > 0) for (const x of [-2.2, 0.8]) {
        g.cylinder(0.3, 0.04, plain(m, '#ffffff', { emissive: '#fff0cf', emissiveIntensity: 0.9 }), x, -0.45, -2.2)
        g.add(new k.T.TorusGeometry(0.33, 0.045, 10, 40), plain(m, white), x, -0.45, -2.2, [Math.PI / 2, 0, 0])
      }
    }
    k.box(0.2, 0.9, 6, wood(m), 0, 4.95, -1.5)
    k.box(24, 12, 0.1, m('drywall', { repeat: 2 }), 0, 0, -5)
  } },
  'wall-frame': { size: [560, 350], camera: [-6.4, 4.8, 9.6], target: [0.2, 3.05, 0], fov: 34, floor: 0, build(k) {
    const m = k.material
    studs(k, { width: 8, height: 6.2 })
    k.box(3.1, 6.1, 0.06, m('drywall'), -2.55, 3.05, 0.27)
    k.box(8.1, 6.2, 0.06, m('osb', { repeat: 2 }), 0, 3.1, -0.27)
    k.box(8.2, 6.3, 0.12, m('siding', { repeat: 3, repeatY: 1 }), 0, 3.1, -0.37)
    k.box(8.4, 0.25, 0.9, m('floorboard', { repeat: 2 }), 0, -0.1, 0)
  } },
  'open-window': { size: [560, 350], camera: [-2.6, 3.2, 8.6], target: [0, 2.6, 0], fov: 34, build(k) {
    const m = k.material, trim = plain(m, '#fbfaf7')
    k.box(20, 14, 0.3, m('siding', { repeat: 6, repeatY: 2.4 }), 0, 2.6, -0.3)
    for (const x of [-1.55, 1.55]) k.box(0.34, 4.4, 0.24, trim, x, 2.7, 0)
    for (const y of [0.5, 4.9]) k.box(3.7, 0.34, 0.28, trim, 0, y, 0.02)
    for (const [y, z] of [[1.75, 0.06], [3.75, 0]]) {
      k.box(2.7, 1.9, 0.05, glass(m), 0, y, z - 0.04)
      for (const x of [-1.3, 1.3]) k.box(0.16, 2, 0.14, trim, x, y, z)
      for (const s of [-0.95, 0.95]) k.box(2.7, 0.16, 0.14, trim, 0, y + s, z)
      k.box(0.06, 1.8, 0.08, trim, 0, y, z); k.box(2.5, 0.06, 0.08, trim, 0, y, z)
    }
    k.box(4, 0.16, 0.5, trim, 0, 0.36, 0.12)
  } },
  'open-skylight': { size: [560, 350], camera: [-3.5, 5.2, 8.6], target: [0, 1.4, 0], fov: 34, build(k) {
    const m = k.material, g = k.group(0, 1.4, 0, [0.62, 0, 0])
    g.box(20, 0.3, 16, m('shingle', { repeat: 4.6, repeatY: 4 }), 0, 0, 0)
    g.box(2.9, 0.42, 4, plain(m, '#5a6267', { metalness: 0.3, roughness: 0.5 }), 0, 0.28, 0)
    g.box(2.45, 0.08, 3.55, glass(m), 0, 0.5, 0)
    for (const s of [-1.35, 1.35]) g.box(0.24, 0.12, 4.1, plain(m, '#454c50', { metalness: 0.3 }), s, 0.55, 0)
    for (const s of [-1.95, 1.95]) g.box(2.9, 0.12, 0.24, plain(m, '#454c50', { metalness: 0.3 }), 0, 0.55, s)
  } },
  'open-door': { size: [560, 350], camera: [-3.6, 4, 11.4], target: [0, 3.35, 0], fov: 36, build(k) {
    const m = k.material, trim = plain(m, '#fbfaf7'), panel = plain(m, '#b4713a', { roughness: 0.55 }), inset = plain(m, '#9d5e2d')
    k.box(24, 16, 0.3, m('siding', { repeat: 8, repeatY: 2.7 }), 0, 6, -0.3)
    k.box(24, 0.3, 8, m('concrete', { repeat: 3 }), 0, -0.45, 3.6)
    k.box(3.2, 6.8, 0.2, panel, 0, 3.4, -0.02)
    for (const [y, h] of [[1.2, 1.7], [3.3, 1.7]]) for (const x of [-0.72, 0.72]) { k.box(1.05, h, 0.06, inset, x, y, 0.08); k.box(0.8, h - 0.3, 0.08, panel, x, y, 0.11) }
    for (const x of [-0.72, 0.72]) k.box(1.05, 1.5, 0.06, glass(m), x, 5.4, 0.09)
    for (const x of [-1.8, 1.8]) k.box(0.36, 7.2, 0.28, trim, x, 3.5, 0)
    k.box(4.1, 0.4, 0.34, trim, 0, 7.05, 0.02)
    k.cylinder(0.12, 0.2, plain(m, '#d9b566', { metalness: 0.7, roughness: 0.25 }), 1.3, 3.1, 0.16, [Math.PI / 2, 0, 0])
    k.box(5.2, 0.35, 2, m('concrete'), 0, -0.2, 0.9)
  } },
  'floor-garage': { size: [560, 350], camera: [-6.6, 4.2, 10.4], target: [0, 2.7, 0], fov: 34, floor: -0.02, build(k) {
    const m = k.material
    joists(k, { width: 9.33, from: -2.6, to: 1.6, depth: 0.8, y: 4.4 })
    k.box(9.6, 0.12, 4.3, m('floorboard', { repeat: 2 }), 0, 5.1, -0.6)
    k.box(9.6, 0.06, 4.3, m('drywall'), 0, 3.95, -0.5); k.box(9.6, 0.34, 0.12, wood(m), 0, 4.14, 1.68)
    for (const x of [-4.6, 4.6]) k.box(0.5, 4, 4.2, m('siding', { repeat: 1, repeatY: 0.7 }), x, 1.95, -0.5)
    k.box(9.6, 3.9, 0.2, m('drywall'), 0, 1.95, -2.6)
    for (let i = 0; i < 4; i++) k.box(7.6, 0.86, 0.1, plain(m, cream), 0, 0.46 + i * 0.9, 1.35)
    for (let i = 0; i < 4; i++) for (let j = -2; j < 3; j++) k.box(1.2, 0.5, 0.12, plain(m, '#dfd3c0'), j * 1.45, 0.46 + i * 0.9, 1.38)
    k.box(10, 0.12, 5, m('concrete'), 0, -0.06, -0.2)
  } },
  'floor-cantilever': { size: [560, 350], camera: [-7.4, 1.5, 9.4], target: [0, 2.75, 0], fov: 34, light: [-6, 3, 9], floor: -0.02, build(k) {
    const m = k.material
    joists(k, { width: 8, from: -2.4, to: 2.6, depth: 0.75, y: 3.7 })
    k.box(8.4, 0.12, 5.2, m('floorboard', { repeat: 2 }), 0, 4.35, 0.1)
    k.box(8.2, 2.2, 0.3, m('siding', { repeat: 3, repeatY: 0.4 }), 0, 5.5, 2.45)
    k.box(8.2, 3.3, 0.4, m('siding', { repeat: 3, repeatY: 0.6 }), 0, 1.62, 0.4)
    k.box(11, 0.15, 7, m('concrete'), 0, -0.08, 1)
  } },
  'floor-crawl': { size: [560, 350], camera: [-6.8, 4.3, 9.6], target: [0, 1.6, 0], fov: 34, build(k) {
    const m = k.material
    joists(k, { width: 9.33, from: -2.6, to: 2.2, depth: 0.8, y: 2.6 })
    k.box(9.7, 0.12, 4.9, m('floorboard', { repeat: 2 }), 0, 3.3, -0.6)
    for (const x of [-4.55, 4.55]) k.box(0.6, 2.2, 4.8, m('concrete'), x, 1, -0.2)
    k.box(9.7, 2.2, 0.5, m('concrete'), 0, 1, -2.7)
    k.box(11.4, 0.5, 6.6, m('soil', { repeat: 2 }), 0, -0.35, 0)
    k.box(0.5, 1.9, 0.5, m('concrete'), 0, 1, 1.5)
  } },
  'floor-other': { size: [560, 350], camera: [-6.6, 4.4, 9.8], target: [0, 1.75, 0], fov: 34, floor: 0, build(k) {
    const m = k.material
    joists(k, { width: 9.33, from: -2.6, to: 2.2, depth: 0.8, y: 2.6 })
    k.box(9.7, 0.12, 4.2, m('floorboard', { repeat: 2 }), 0, 3.3, -0.9)
    for (const x of [-4.4, 4.4]) for (const z of [-2.3, 2]) k.box(0.5, 2.2, 0.5, wood(m), x, 1.1, z)
    k.box(9.8, 0.7, 0.2, wood(m), 0, 2.6, 2.3)
  } },
  'found-basement': { size: [560, 350], camera: [-6.8, 5.6, 10], target: [0.2, 2.4, 0], fov: 34, build(k) {
    const m = k.material
    k.box(9.4, 5.2, 0.8, m('concrete'), 0, 2.4, -2.4)
    k.box(0.8, 5.2, 5, m('concrete'), 4.3, 2.4, 0.4)
    k.box(9.6, 0.3, 6, m('concrete'), 0, -0.3, 0.2)
    studs(k, { width: 5.33, height: 4.9, depth: 0.32, z: -1.8, from: -4.6 })
    k.box(9.4, 0.8, 0.14, wood(m), 0, 5.4, -2.7)
    for (let x = -4.5; x < 4.5; x += OC) k.box(STUD, 0.8, 2.6, wood(m), x, 5.4, -1.4)
    k.box(9.4, 0.1, 2.6, m('floorboard', { repeat: 2 }), 0, 5.86, -1.5)
  } },
  'found-crawl': { size: [560, 350], camera: [-7, 4.6, 9.8], target: [0.1, 1.35, 0], fov: 34, build(k) {
    const m = k.material
    k.box(9.6, 2.9, 0.7, m('concrete'), 0, 1.3, -2.5)
    k.box(0.7, 2.9, 5.2, m('concrete'), 4.4, 1.3, 0.2)
    k.box(9.6, 0.5, 6.4, m('gravel', { repeat: 2 }), 0, -0.4, 0.2)
    k.box(8, 2.5, 0.22, m('rigid', { repeat: 2, repeatY: 1 }), -0.5, 1.3, -2.02)
    k.box(1.4, 0.7, 0.12, plain(m, '#59646a'), -2.6, 2.15, -1.88)
    for (let i = 0; i < 4; i++) k.box(1.2, 0.05, 0.14, plain(m, '#aab2b5'), -2.6, 1.93 + i * 0.15, -1.86)
    for (let x = -4.5; x < 4.6; x += OC) k.box(STUD, 0.8, 3, wood(m), x, 3.15, -1.4)
    k.box(9.6, 0.1, 3, m('floorboard', { repeat: 2 }), 0, 3.6, -1.4)
  } },
  'found-slab': { size: [560, 350], camera: [-6.6, 5, 9.4], target: [0, 0.6, 0], fov: 34, build(k) {
    const m = k.material
    k.box(10, 0.75, 6.4, m('soil', { repeat: 2 }), 0, -0.9, 0)
    k.box(9.6, 0.5, 6, m('gravel', { repeat: 2 }), 0, -0.28, 0)
    k.box(9.2, 0.26, 5.6, m('rigid', { repeat: 3, repeatY: 2 }), 0, 0.1, 0)
    k.box(8.4, 0.62, 5, m('concrete'), 0.4, 0.54, -0.3)
    k.box(5.4, 0.1, 4.2, m('floorboard', { repeat: 2 }), 1.9, 0.9, -0.7)
    const w = k.group(0, 0.85, -2.6)
    studs(w, { width: 5.33, height: 2.6, from: -3.6, depth: 0.4 })
  } },

  'eq-furnace': { ...equipment, camera: [-5.4, 4.4, 10], target: [0.1, 3.05, 0], fov: 34, build(k) {
    const m = k.material, body = plain(m, '#b9bfc0', { metalness: 0.15, roughness: 0.55 })
    k.box(2.6, 4.2, 2.3, body, 0, 2.2, 0)
    k.box(2.44, 1.7, 0.06, plain(m, '#cdd2d2'), 0, 1.15, 1.17); k.box(2.44, 2, 0.06, plain(m, '#cdd2d2'), 0, 3.1, 1.17)
    for (let i = 0; i < 6; i++) { k.box(0.8, 0.05, 0.05, dark(m), -0.65, 3.5 + i * 0.1, 1.21); k.box(0.8, 0.05, 0.05, dark(m), 0.65, 3.5 + i * 0.1, 1.21) }
    k.box(0.7, 0.5, 0.03, plain(m, '#f3d25c'), 0.6, 2.75, 1.22); k.box(0.7, 0.42, 0.03, plain(m, white), -0.55, 1.6, 1.22)
    k.box(2.3, 1.5, 2, m('metal'), 0, 5.05, 0)
    k.box(5.6, 1.1, 1.8, m('metal'), 1.3, 6.3, 0)
    k.tube([[-0.8, 4.3, 0.5], [-0.8, 5.2, 0.6], [-1.9, 5.5, 0.6], [-2.1, 7.6, 0.6]], 0.2, steel(m))
    k.box(1.1, 3.8, 2, m('metal'), 1.95, 2.1, -0.1)
    k.tube([[-1.3, 1.6, 0.4], [-2.1, 1.6, 0.4], [-2.2, 3.4, 0.4], [-2.2, 7, 0.2]], 0.06, plain(m, '#d8b23f'))
    k.box(3.6, 0.2, 3, m('concrete'), 0.2, 0, 0)
  } },
  'eq-boiler': { ...equipment, camera: [-4.6, 3.9, 9.4], target: [0.2, 2.75, 0], fov: 34, build(k) {
    const m = k.material
    k.box(26, 20, 0.12, m('drywall', { repeat: 2 }), 0.2, 3.4, -0.9)
    k.box(2.6, 3.7, 1.4, plain(m, '#f1f1ee', { roughness: 0.4 }), -0.5, 3.8, -0.1)
    k.box(2.64, 0.5, 1.44, plain(m, '#d4d8d8'), -0.5, 2.2, -0.1)
    k.box(0.9, 0.36, 0.04, dark(m), -0.5, 2.25, 0.64)
    k.box(0.5, 0.2, 0.05, plain(m, '#6fd0c0', { emissive: '#3aa894', emissiveIntensity: 0.6 }), -0.5, 2.26, 0.66)
    k.cylinder(0.32, 1.7, plain(m, white), -0.5, 6.3, -0.1)
    for (const [x, r] of [[-1.3, 0.07], [-0.8, 0.07], [-0.3, 0.06], [0.2, 0.07]]) k.tube([[x, 1.95, 0], [x, 1.2, 0], [x, 0.2, 0]], r, copper(m))
    k.tube([[0.2, 1, 0], [1.6, 1, 0], [1.7, 2.6, 0], [1.7, 5.6, 0]], 0.07, copper(m))
    k.cylinder(0.52, 1.3, plain(m, '#b43a32', { roughness: 0.4 }), 2.5, 1.9, 0)
    k.tube([[1.7, 3.2, 0], [2.5, 3.2, 0], [2.5, 2.5, 0]], 0.06, copper(m))
    k.cylinder(0.24, 0.42, plain(m, '#2f7a5c'), 1.7, 3.9, 0, [Math.PI / 2, 0, 0])
  } },
  'eq-heatpump': { ...equipment, camera: [-4.6, 3.6, 9.4], target: [0.1, 1.75, 0], fov: 34, build(k) {
    const m = k.material
    outdoor(k)
    k.box(4.3, 3.4, 1.6, plain(m, '#dfe0dc', { roughness: 0.5 }), 0, 1.85, 0)
    k.box(1.1, 3.2, 0.05, plain(m, '#cfd1cd'), 1.5, 1.85, 0.81)
    k.cylinder(1.38, 0.06, dark(m), -0.6, 1.9, 0.8, [Math.PI / 2, 0, 0])
    for (let i = 0; i < 3; i++) k.box(1.15, 0.5, 0.06, plain(m, '#5b6468'), -0.6 + Math.cos(i * 2.09) * 0.62, 1.9 + Math.sin(i * 2.09) * 0.62, 0.86, [0.35, 0, i * 2.09])
    for (let i = 0; i < 8; i++) k.add(new k.T.TorusGeometry(0.2 + i * 0.17, 0.018, 8, 60), plain(m, '#8f989a'), -0.6, 1.9, 0.94)
    for (let i = 0; i < 12; i++) k.box(1.3, 0.02, 0.03, plain(m, '#8f989a'), -0.6 + Math.cos(i * 0.5236) * 0.72, 1.9 + Math.sin(i * 0.5236) * 0.72, 0.94, [0, 0, i * 0.5236])
    for (const x of [-1.6, 1.6]) k.box(0.5, 0.16, 1.8, dark(m), x, 0.08, 0)
    k.tube([[2.15, 0.7, 0], [2.7, 0.65, -0.1], [2.8, 0.3, -1.4]], 0.09, plain(m, '#eceae5'))
    k.box(0.62, 0.42, 0.03, plain(m, white), 1.5, 2.9, 0.85); k.box(0.62, 0.09, 0.035, plain(m, '#2f7a5c'), 1.5, 3.03, 0.86)
  } },
  'eq-ac': { ...equipment, camera: [-4.4, 5, 8.6], target: [0.1, 1.55, 0], fov: 34, build(k) { condenser(k, '#a9b1b0') } },
  'eq-ductless': { ...equipment, floor: undefined, camera: [-3.4, 1.6, 8.6], target: [0, 2.2, 0], fov: 34, build(k) {
    const m = k.material
    k.box(26, 20, 0.12, m('drywall', { repeat: 2 }), 0, 2.4, -0.8)
    k.box(5.2, 1.6, 1.15, plain(m, '#fbfbf9', { roughness: 0.35 }), 0, 3.1, -0.15)
    k.box(5.2, 0.1, 1.2, plain(m, '#dcdedb'), 0, 2.42, -0.12)
    k.box(4.6, 0.1, 0.62, plain(m, '#eef0ed'), 0, 2.24, 0.32, [0.55, 0, 0])
    k.box(4.5, 0.18, 0.1, dark(m), 0, 2.36, 0.38)
    k.box(0.36, 0.1, 0.03, plain(m, '#6fd0c0', { emissive: '#3aa894', emissiveIntensity: 0.8 }), 1.9, 2.75, 0.44)
    k.box(0.5, 3.6, 0.36, plain(m, '#f3f2ee'), 2.9, 1.1, -0.55)
  } },
  'eq-roomac': { ...equipment, floor: undefined, camera: [-3.4, 2.6, 8.4], target: [0, 1.9, 0], fov: 34, build(k) {
    const m = k.material, trim = plain(m, '#fbfaf7')
    k.box(26, 20, 0.12, m('drywall', { repeat: 2 }), 0, 2, -0.5)
    k.box(3.5, 2.3, 0.05, glass(m), 0, 3.8, -0.4)
    for (const x of [-1.95, 1.95]) k.box(0.34, 5, 0.3, trim, x, 2.5, -0.3)
    k.box(4.2, 0.3, 0.32, trim, 0, 5, -0.3); k.box(4.4, 0.22, 0.6, trim, 0, 0.32, -0.2); k.box(3.6, 0.2, 0.2, trim, 0, 2.6, -0.3)
    k.box(3.3, 2, 1.3, plain(m, '#eef0ee', { roughness: 0.45 }), 0, 1.5, 0.2)
    for (let i = 0; i < 9; i++) k.box(2.1, 0.06, 0.05, plain(m, '#8d9698'), -0.4, 0.85 + i * 0.16, 0.87)
    k.box(0.72, 1.4, 0.05, plain(m, '#c9cecd'), 1.15, 1.5, 0.86)
    for (const y of [1.85, 1.35]) k.cylinder(0.16, 0.12, dark(m), 1.15, y, 0.9, [Math.PI / 2, 0, 0])
  } },
  'eq-baseboard': { ...equipment, camera: [-5, 2.6, 8.4], target: [0, 1.2, 0], fov: 34, build(k) {
    const m = k.material
    k.box(26, 20, 0.12, m('drywall', { repeat: 2 }), 0, 2.6, -0.7); k.box(24, 0.1, 9, m('floorboard', { repeat: 4 }), 0, -0.05, 3.6)
    k.box(6.6, 1.1, 0.5, plain(m, '#f3f2ee'), 0, 0.75, -0.38)
    k.box(6.4, 0.14, 0.12, plain(m, '#c9682f', { emissive: '#b23e12', emissiveIntensity: 0.5 }), 0, 0.36, -0.1)
    for (let i = 0; i < 60; i++) k.box(0.02, 0.2, 0.2, steel(m), -3.1 + i * 0.105, 0.36, -0.18)
    k.box(6.5, 0.1, 0.12, dark(m), 0, 1.16, -0.12)
    k.box(0.75, 1.1, 0.16, plain(m, white), 2.2, 3.4, -0.58); k.cylinder(0.24, 0.12, plain(m, '#d4d8d8'), 2.2, 3.45, -0.46, [Math.PI / 2, 0, 0])
  } },
  'eq-stove': { ...equipment, camera: [-4.8, 4, 9.6], target: [0, 2.7, 0], fov: 34, build(k) {
    const m = k.material, iron = plain(m, '#33383b', { roughness: 0.55, metalness: 0.25 })
    k.box(5, 0.2, 4, m('concrete'), 0, 0, 0)
    k.box(3.3, 2.7, 2.2, iron, 0, 2, 0); k.box(3.6, 0.16, 2.5, iron, 0, 3.42, 0)
    for (const x of [-1.3, 1.3]) for (const z of [-0.8, 0.8]) k.cylinder(0.12, 0.6, iron, x, 0.4, z)
    k.box(2.3, 1.6, 0.06, plain(m, '#ff9a3c', { emissive: '#ff6a12', emissiveIntensity: 1.1 }), 0, 2.1, 1.1)
    for (const [x, h, c] of [[-0.6, 0.8, '#ffd15c'], [0, 1.15, '#ffe08a'], [0.55, 0.7, '#ffc04a']]) k.add(new k.T.ConeGeometry(0.3, h, 20), plain(m, c, { emissive: c, emissiveIntensity: 0.9 }), x, 1.5 + h / 2, 1.14)
    for (const y of [1.22, 2.96]) k.box(2.6, 0.18, 0.16, iron, 0, y, 1.14)
    for (const x of [-1.2, 0, 1.2]) k.box(0.16, 1.8, 0.16, iron, x, 2.1, 1.16)
    k.cylinder(0.42, 4.4, iron, 0, 5.6, -0.3)
  } },
  'eq-packaged': { ...equipment, camera: [-5, 4.6, 9.8], target: [0.1, 1.75, 0], fov: 34, build(k) {
    const m = k.material
    outdoor(k)
    k.box(4.8, 3, 2.7, plain(m, '#c8cdca', { roughness: 0.5 }), 0, 1.6, 0)
    k.box(4.9, 0.12, 2.8, plain(m, '#9aa3a3'), 0, 3.14, 0)
    for (let i = 0; i < 15; i++) k.box(2, 0.05, 0.05, plain(m, '#5a6266'), -1.2, 0.55 + i * 0.155, 1.36)
    k.box(2.1, 2.6, 0.04, plain(m, '#d7dbd8'), 1.2, 1.6, 1.36)
    k.cylinder(0.95, 0.08, dark(m), -1.1, 3.24, 0)
    for (let i = 0; i < 5; i++) k.add(new k.T.TorusGeometry(0.2 + i * 0.18, 0.016, 8, 48), steel(m), -1.1, 3.31, 0, [Math.PI / 2, 0, 0])
    k.box(1.5, 1.3, 1.6, m('metal'), 3, 1.5, -0.4)
    k.box(0.7, 0.4, 0.03, plain(m, white), 1.2, 2.5, 1.39)
  } },
  'eq-tank': { ...equipment, camera: [-4.2, 4, 10], target: [0.1, 2.85, 0], fov: 34, build(k) {
    const m = k.material
    k.cylinder(1.2, 4.6, plain(m, '#c9cdcc', { metalness: 0.12, roughness: 0.45 }), 0, 2.6, 0)
    k.cylinder(1.22, 0.14, plain(m, '#8f9799'), 0, 4.95, 0); k.cylinder(1.22, 0.24, plain(m, '#6f787b'), 0, 0.3, 0)
    k.add(new k.T.ConeGeometry(0.62, 0.34, 32), steel(m), 0, 5.2, 0); k.cylinder(0.28, 2.4, steel(m), 0, 6.4, 0)
    k.tube([[-0.7, 5, 0.2], [-0.7, 6.4, 0.2], [-2.4, 6.7, 0.2]], 0.07, copper(m)); k.tube([[0.7, 5, 0.2], [0.7, 6.1, 0.2], [2.4, 6.3, 0.2]], 0.07, copper(m))
    k.box(0.75, 0.62, 0.42, plain(m, '#2f3639'), 0, 0.95, 1.22); k.cylinder(0.17, 0.12, plain(m, '#c8453a'), 0, 0.98, 1.46, [Math.PI / 2, 0, 0])
    k.tube([[0.36, 0.95, 1.25], [1.7, 0.95, 1], [1.8, 2.6, 0.7], [1.8, 6, 0.4]], 0.06, plain(m, '#d8b23f'))
    k.box(0.92, 1.1, 0.03, plain(m, '#f3d25c'), -0.12, 3.1, 1.2); k.box(0.75, 0.3, 0.035, plain(m, white), -0.12, 3.4, 1.21)
    k.tube([[1.15, 4.4, 0.3], [1.45, 4.4, 0.35], [1.48, 3.5, 0.35], [1.48, 0.9, 0.35]], 0.06, copper(m))
    k.cylinder(1.6, 0.2, m('concrete'), 0, 0.05, 0)
  } },
  'eq-tankless': { ...equipment, floor: undefined, camera: [-3.6, 2.4, 8.8], target: [0.1, 2.3, 0], fov: 34, build(k) {
    const m = k.material
    k.box(26, 20, 0.12, m('drywall', { repeat: 2 }), 0, 2.4, -0.7)
    k.box(2.3, 3.4, 1.05, plain(m, '#eceeed', { roughness: 0.38 }), 0, 3, -0.1)
    k.box(2.34, 0.14, 1.1, plain(m, '#c2c8c8'), 0, 1.4, -0.1)
    k.box(0.72, 0.34, 0.04, dark(m), 0, 1.85, 0.44); k.box(0.44, 0.18, 0.05, plain(m, '#6fd0c0', { emissive: '#3aa894', emissiveIntensity: 0.7 }), 0, 1.86, 0.45)
    k.cylinder(0.3, 1.5, plain(m, white), 0, 5.4, -0.1)
    for (const [x, c] of [[-0.75, copper(m)], [0, plain(m, '#d8b23f')], [0.75, copper(m)]]) { k.tube([[x, 1.35, 0], [x, 0.6, 0], [x, -1, 0]], 0.07, c); k.box(0.3, 0.16, 0.2, plain(m, x ? x < 0 ? '#2f6db0' : '#c8453a' : '#d8b23f'), x, 0.55, 0.1) }
  } },
  'eq-hpwh': { ...equipment, camera: [-4.2, 4, 10], target: [0.1, 2.9, 0], fov: 34, build(k) {
    const m = k.material
    k.cylinder(1.2, 4, plain(m, '#d8dcdb', { roughness: 0.42 }), 0, 2.2, 0); k.cylinder(1.24, 1.7, plain(m, '#59666b', { roughness: 0.5 }), 0, 5, 0); k.cylinder(1.26, 0.12, plain(m, '#39444a'), 0, 5.9, 0)
    for (let i = 0; i < 8; i++) k.add(new k.T.TorusGeometry(1.25, 0.02, 8, 60, 1.5), dark(m), 0, 4.45 + i * 0.14, 0, [Math.PI / 2, 0, 0.9])
    k.box(0.86, 0.6, 0.05, dark(m), -0.1, 5.05, 1.24); k.box(0.56, 0.24, 0.06, plain(m, '#6fd0c0', { emissive: '#3aa894', emissiveIntensity: 0.7 }), -0.1, 5.12, 1.25)
    k.box(0.92, 1.1, 0.03, plain(m, '#f3d25c'), -0.12, 2.9, 1.2)
    k.tube([[1.1, 3.6, 0.2], [2.1, 3.6, 0.2], [2.2, 6.6, 0.1]], 0.07, copper(m)); k.tube([[1.1, 0.9, 0.2], [2.5, 0.9, 0.2], [2.6, 6.6, 0.1]], 0.07, copper(m))
    k.cylinder(1.6, 0.2, m('concrete'), 0, 0.05, 0)
  } },
  'eq-indirect': { ...equipment, camera: [-4.6, 4, 10.4], target: [0.2, 2.75, 0], fov: 34, build(k) {
    const m = k.material
    k.cylinder(1.15, 4.2, plain(m, '#8fb0b8', { roughness: 0.45 }), 1.3, 2.3, 0); k.cylinder(1.17, 0.14, plain(m, '#5f7d85'), 1.3, 4.45, 0)
    k.box(2, 3, 1.9, plain(m, '#b8463c', { roughness: 0.5 }), -1.7, 1.7, 0); k.box(1.6, 0.9, 0.05, plain(m, '#d9d4cb'), -1.7, 2.4, 0.97); k.cylinder(0.3, 3, steel(m), -1.7, 4.6, -0.3)
    k.tube([[-0.7, 2.5, 0.3], [0, 2.5, 0.4], [0.3, 3.2, 0.4]], 0.08, copper(m)); k.tube([[-0.7, 1.1, 0.3], [-0.2, 1.1, 0.4], [0.3, 1.4, 0.4]], 0.08, copper(m))
    k.tube([[1.3, 4.5, 0], [1.3, 5.6, 0], [3, 6, 0]], 0.07, copper(m)); k.box(5.6, 0.2, 3.2, m('concrete'), 0, 0.02, 0)
  } },

  'test-blower': { size: [600, 720], camera: [-2.4, 4.1, 14.4], target: [0.15, 3.72, 0], fov: 33, light: [-6, 9, 10], sun: 2.2, ambient: 2.1, build(k) {
    const m = k.material, trim = plain(m, '#f7f4ee'), red = plain(m, '#c9202b', { roughness: 0.8 }), strap = plain(m, '#20262a')
    k.box(24, 18, 0.2, plain(m, '#e4dccf'), 0, 6, -0.5); k.box(14, 0.12, 8, m('floorboard', { repeat: 2.4 }), 0, -0.08, 3)
    for (const x of [-2.15, 2.15]) k.box(0.55, 7.6, 0.42, trim, x, 3.7, -0.25)
    k.box(4.9, 0.55, 0.46, trim, 0, 7.55, -0.24)
    const cloth = new k.T.PlaneGeometry(3.75, 7.2, 40, 70), p = cloth.attributes.position
    for (let i = 0; i < p.count; i++) p.setZ(i, Math.sin(p.getX(i) * 2.4 + p.getY(i) * 0.8) * 0.035 + Math.sin(p.getY(i) * 3.1) * 0.03 + 0.12 * Math.cos(p.getX(i) * 0.8))
    cloth.computeVertexNormals(); k.add(cloth, red, 0, 3.65, -0.12)
    for (const x of [-1.84, 1.84]) k.box(0.12, 7.2, 0.14, strap, x, 3.65, 0)
    for (const y of [7.2, 5.95, 2.75, 0.12]) { k.box(3.8, 0.13, 0.1, strap, 0, y, 0.06); k.box(0.42, 0.24, 0.16, strap, 0, y, 0.1) }
    k.box(1.1, 1, 0.05, plain(m, '#dfeef0', { roughness: 0.2 }), -0.5, 4.8, 0.1); k.box(1.2, 1.1, 0.03, plain(m, '#e9e4da'), -0.5, 4.8, 0.08)
    const f = k.group(0, 1.42, 0.35)
    f.cylinder(1.34, 0.75, strap, 0, 0, 0, [Math.PI / 2, 0, 0]); f.add(new k.T.TorusGeometry(1.34, 0.085, 14, 80), plain(m, '#d4252f'), 0, 0, 0.4)
    f.cylinder(1.2, 0.05, plain(m, '#11161a'), 0, 0, 0.36, [Math.PI / 2, 0, 0])
    for (let i = 0; i < 7; i++) f.box(0.95, 0.42, 0.05, plain(m, '#59646b'), Math.cos(i * 0.898) * 0.62, Math.sin(i * 0.898) * 0.62, 0.41, [0.45, 0, i * 0.898])
    for (let i = 1; i < 8; i++) f.add(new k.T.TorusGeometry(i * 0.165, 0.012, 8, 60), plain(m, '#b9c1c5'), 0, 0, 0.54)
    for (let i = 0; i < 8; i++) f.box(2.5, 0.024, 0.024, plain(m, '#b9c1c5'), 0, 0, 0.53, [0, 0, i * 0.3927])
    f.cylinder(0.23, 0.16, plain(m, '#d4252f'), 0, 0, 0.55, [Math.PI / 2, 0, 0])
    const g = k.group(1.25, 5, 0.3)
    g.box(0.82, 1.35, 0.22, plain(m, '#2b3338', { roughness: 0.5 })); g.box(0.64, 0.42, 0.03, plain(m, '#cfe3dd', { emissive: '#7fb3a5', emissiveIntensity: 0.25 }), 0, 0.36, 0.12)
    for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) g.box(0.14, 0.11, 0.04, plain(m, c === 2 && r === 2 ? '#2f9d78' : '#8d989d'), -0.22 + c * 0.22, -0.02 - r * 0.2, 0.12)
    k.tube([[1.35, 4.3, 0.35], [1.55, 3.6, 0.5], [1.45, 2.8, 0.55], [0.95, 2.45, 0.6]], 0.05, plain(m, '#e7c32c')); k.tube([[1.15, 4.3, 0.35], [1.25, 3.7, 0.45], [1.7, 2.6, 0.3], [1.8, 0.7, 0.2]], 0.045, plain(m, '#2f7fc0'))
    const d = k.group(2.35, 3.68, 0, [0, -1.05, 0])
    d.box(3.5, 7.3, 0.16, trim, 1.78, 0, 0); for (const [y, h] of [[2.3, 1.8], [-0.1, 2.2], [-2.5, 1.7]]) d.box(2.5, h, 0.04, plain(m, '#ebe6dd'), 1.78, y, 0.09)
    d.cylinder(0.13, 0.22, plain(m, '#33383b', { metalness: 0.5 }), 3.2, -0.5, 0.18, [Math.PI / 2, 0, 0])
  } },
  'test-combustion': { ...equipment, camera: [-3.6, 4, 8.8], target: [0.2, 2.5, 0], fov: 34, build(k) {
    const m = k.material
    k.box(8, 0.2, 5, m('concrete'), 0, 0, 0); k.cylinder(1.1, 3.6, plain(m, '#c9cdcc', { roughness: 0.45 }), 1.7, 1.9, -0.6); k.add(new k.T.ConeGeometry(0.6, 0.34, 32), steel(m), 1.7, 3.95, -0.6); k.cylinder(0.27, 2.4, steel(m), 1.7, 5.2, -0.6)
    k.box(0.7, 0.6, 0.4, dark(m), 1.7, 0.75, 0.55)
    const g = k.group(-1.3, 2.4, 1.2, [-0.18, 0.28, 0.06]); g.box(1.7, 3.1, 0.5, plain(m, '#1f5f51', { roughness: 0.45 })); g.box(1.5, 2.9, 0.54, plain(m, '#29333a', { roughness: 0.5 })); g.box(1.2, 1.05, 0.04, plain(m, '#dcebe5', { emissive: '#8fc4b3', emissiveIntensity: 0.25 }), 0, 0.72, 0.28)
    for (let i = 0; i < 3; i++) g.box(0.8 - i * 0.14, 0.08, 0.02, plain(m, '#24584c'), -0.1 - i * 0.07, 1.02 - i * 0.26, 0.31)
    for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) g.box(0.27, 0.2, 0.06, plain(m, r === 2 && c === 1 ? '#d99a3c' : '#a7b1b5'), -0.38 + c * 0.38, -0.2 - r * 0.36, 0.29)
    k.tube([[-1.3, 0.8, 1.2], [-0.9, 0.35, 1.5], [0.2, 0.6, 1.5], [0.6, 3.2, 0.6], [1.45, 4.7, -0.2]], 0.06, plain(m, '#1d2225')); k.cylinder(0.05, 1.2, steel(m), 1.62, 4.72, -0.3, [0.2, 0, 1.1])
  } },
  'test-duct': { ...equipment, camera: [-4.8, 4.2, 9.6], target: [0.2, 2.2, 0], fov: 34, build(k) {
    const m = k.material
    k.box(8, 0.1, 5, m('floorboard', { repeat: 2 }), 0, 0, 0)
    k.box(5.6, 1.4, 1.5, m('metal'), 0.6, 4.6, -1); k.box(1.3, 2.4, 1.4, m('metal'), 2.4, 2.9, -1); k.box(1.7, 0.2, 1.8, dark(m), 2.4, 1.65, -1)
    const f = k.group(-1.7, 1.35, 0.8, [0, 0.35, 0]); f.cylinder(1.05, 0.8, dark(m), 0, 0, 0, [Math.PI / 2, 0, 0]); f.add(new k.T.TorusGeometry(1.05, 0.08, 14, 70), plain(m, '#1f7a5f'), 0, 0, 0.42)
    for (let i = 0; i < 6; i++) f.box(0.72, 0.34, 0.05, plain(m, '#6b767c'), Math.cos(i * 1.047) * 0.5, Math.sin(i * 1.047) * 0.5, 0.42, [0.45, 0, i * 1.047])
    for (let i = 1; i < 6; i++) f.add(new k.T.TorusGeometry(i * 0.18, 0.012, 8, 50), steel(m), 0, 0, 0.5)
    f.box(1.5, 0.16, 1, dark(m), 0, -1.2, 0)
    for (let i = 0; i < 30; i++) { const t = i / 29, x = -1.5 + t * 3.9, y = 1.35 + Math.sin(t * Math.PI) * 0.35 + t * 0.1; k.add(new k.T.TorusGeometry(0.55, 0.08, 10, 30), plain(m, '#e3e2dc'), x, y, -0.05 - t * 0.9, [0, Math.PI / 2 + 0.25, 0]) }
  } },
  'test-vent': { ...equipment, floor: undefined, camera: [-3.2, -1.4, 8.2], target: [0, 1.1, 0], fov: 36, light: [-5, 2, 9], build(k) {
    const m = k.material
    k.box(26, 0.14, 14, m('drywall', { repeat: 2 }), 0, 2.6, -1); k.box(26, 14, 0.14, plain(m, '#d9e6e1'), 0, -4.4, -5)
    k.box(3.2, 0.2, 3.2, plain(m, '#fbfaf7'), 0, 2.45, -0.6)
    for (let i = 0; i < 11; i++) k.box(2.7, 0.1, 0.08, plain(m, '#aeb7b8'), 0, 2.34, -1.85 + i * 0.25)
    for (const x of [-1.1, 0, 1.1]) k.tube([[x, 0.1, -0.4], [x + 0.22, 0.7, -0.5], [x - 0.2, 1.3, -0.6], [x, 1.9, -0.6]], 0.05, plain(m, '#2f8f73')), k.add(new k.T.ConeGeometry(0.16, 0.36, 20), plain(m, '#2f8f73'), x, 2.02, -0.6)
  } },
  'test-safety': { ...equipment, floor: undefined, camera: [-3, 1.9, 8.2], target: [0, 1.6, 0], fov: 34, build(k) {
    const m = k.material
    k.box(26, 20, 0.12, m('drywall', { repeat: 2 }), 0, 1.8, -0.7)
    k.cylinder(1.25, 0.42, plain(m, '#fbfaf7', { roughness: 0.4 }), -1.5, 2.8, -0.42, [Math.PI / 2, 0, 0], 1.1)
    for (let i = 0; i < 3; i++) k.add(new k.T.TorusGeometry(0.5 + i * 0.16, 0.025, 8, 60), plain(m, '#c4cac8'), -1.5, 2.8, -0.2)
    k.cylinder(0.24, 0.1, plain(m, '#e7e9e6'), -1.5, 2.8, -0.18, [Math.PI / 2, 0, 0]); k.cylinder(0.055, 0.05, plain(m, '#2fae7e', { emissive: '#2fae7e', emissiveIntensity: 1 }), -0.95, 2.4, -0.2, [Math.PI / 2, 0, 0])
    k.box(1.9, 2.5, 0.46, plain(m, '#fbfaf7', { roughness: 0.4 }), 1.6, 1.4, -0.4); k.box(1.2, 0.6, 0.04, dark(m), 1.6, 1.95, -0.16); k.box(0.2, 0.36, 0.05, plain(m, '#6fd0c0', { emissive: '#3aa894', emissiveIntensity: 0.9 }), 1.6, 1.95, -0.15)
    for (let i = 0; i < 5; i++) k.box(1.1, 0.06, 0.04, plain(m, '#c4cac8'), 1.6, 0.5 + i * 0.18, -0.16)
  } },
}
