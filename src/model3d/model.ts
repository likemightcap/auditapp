import { accessFeatures, type AccessCuts } from './access.ts'
import type { Project } from '../types.ts'
import { calculateProjectMetrics } from '../utils/calculations.ts'
import { sortFloorsByPresetOrder } from '../constants/floors.ts'
import {
  Mesh,
  area,
  bounds,
  clip,
  edges,
  eps,
  merge,
  minus,
  point,
  type Material,
  type Shape,
  type Vector,
} from './geometry.ts'
import { glb } from './glb.ts'
import { assemblyPlaces, readConstruction, type Assembly, type Construction } from './construction.ts'
import { BOARD, cavity, framingName, insulationName, rim, spansX } from './framing.ts'
import { isLevelAttic, readPlan, type Cell } from './plan.ts'
import { alignAttics } from './attic.ts'
import { openSides, supports } from './specialSpaces.ts'
import { gables, roof } from './roof.ts'
import { walls, type BuildState } from './walls.ts'

const num = (x: number) => x.toLocaleString('en-US', { maximumFractionDigits: 1 })
const sqft = (a: number) => num(a) + ' ft²'
const center = (shape: Shape, h: number): Vector => {
  const b = bounds(shape)
  return [b.cx, b.cy, h]
}
const span = (c: Cell) => c.shape.flat(2).map((p) => c.height(...p))
const levelName = (name: string) => (name.trim() || 'upper floor').toLowerCase()
const flat = (c: Cell) => Math.max(...span(c)) - Math.min(...span(c)) < eps
const shapeOf = (cells: Cell[]) => merge(...cells.map((c) => c.shape))
const names: Record<string, string> = {
  Attic: 'Attic',
  Porch: 'Porch / patio',
  Carport: 'Carport',
  Sunroom: 'Sunroom',
  Knee: 'Knee wall',
  Open: 'Open space',
  Garage: 'Garage',
  Crawl: 'Crawlspace',
  Slab: 'Slab',
  Basement: 'Basement',
}
const icons: Record<string, string> = {
  Attic: 'attic',
  Porch: 'roof',
  Carport: 'garage',
  Sunroom: 'floor',
  Knee: 'attic',
  Open: 'layers',
  Garage: 'garage',
  Crawl: 'foundation',
  Slab: 'foundation',
  Basement: 'foundation',
  Story0: 'floor',
}
const sideNames = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW']
const directions = ['North', 'Northeast', 'East', 'Southeast', 'South', 'Southwest', 'West', 'Northwest']

function horizontal(state: BuildState, parts: Cell[], outline: Shape, cuts: AccessCuts) {
  const { shell, house, pins } = state
  const floors = new Map<number, Shape>()
  for (const c of parts) {
    if (!floors.has(c.order)) floors.set(c.order, shapeOf(parts.filter((p) => p.order === c.order)))
  }
  const maxOrder = Math.max(...parts.filter((c) => c.role === 'story').map((c) => c.order))
  const pitched = parts.filter(
    (c) =>
      c.role === 'story' &&
      c.order === maxOrder &&
      flat(c) &&
      !floors.has(c.order + 1) &&
      ['standard', 'none'].includes(c.source.metadata.ceilingType ?? 'standard') &&
      Math.min(c.source.width, c.source.height) > 5 &&
      c.source.metadata.shapeType !== 'bumpout' &&
      !c.floor.entities.some((e) => e.type === 'skylight'),
  )
  const capCells: Cell[] = []
  // A flat ceiling without a mapped attic may still have an illustrative
  // pitched cover. Keep that void out of the floor and thermal totals.
  for (const c of parts) {
    const { role, layer, conditioned, bottom, shape } = c
    const basement = c.order < 0,
      garage = role === 'garage',
      attic = role === 'attic'
    // A profiled attic is a thin assembly directly over the mapped ceiling.
    if (c.seat) {
      roof(
        state,
        c,
        shape,
        outline,
        c.room?.conditioned ? (c.conditioned ? shape : cuts.deck(c)) : [],
        undefined,
        cuts.deck(c),
      )
      continue
    }
    let floor = conditioned && role !== 'open' ? cuts.deck(c) : []
    const contact = state.contacts.get(layer) ?? { overGarage: 0, exposed: 0 }
    state.contacts.set(layer, contact)
    const baseSurface = (mat: Material, p: Shape, label: string) => {
      if (!p.length) return
      shell.group(layer, label).plate(mat, p, (x, y) => [x, y, bottom], undefined, mat, mat, true)
      if (mat === 'ToGarage' || mat === 'Cantilever' || mat === 'ToCrawl')
        edges(p, (a, b) =>
          shell.group(layer, 'Floor perimeter').beam('Outline', point(a, bottom), point(b, bottom), 0.035),
        )
    }
    for (const d of parts) {
      if (
        openSides(d.role) ||
        !floor.length ||
        d.order !== c.order - 1 ||
        !flat(d) ||
        Math.abs(d.height(0, 0) - bottom) > eps
      )
        continue
      const common = clip(floor, d.shape)
      if (!common.length) continue
      floor = minus(floor, common)
      if (d.conditioned) continue
      const size = area(common)
      if (d.role === 'garage') {
        baseSurface('ToGarage', common, 'Floor above garage')
        state.overGarage += size
        contact.overGarage += size
      } else if (d.role === 'slab') baseSurface('ToGround', common, 'Floor on slab')
      else {
        baseSurface('ToCrawl', common, 'Floor above unconditioned space')
        if (d.role === 'crawl') state.overCrawl += size
      }
    }
    if (floor.length) {
      const exposed = !basement && floors.has(c.order - 1)
      baseSurface(exposed ? 'Cantilever' : 'ToGround', floor, exposed ? 'Exposed floor' : 'Lower boundary')
      if (exposed) {
        state.exposed += area(floor)
        contact.exposed += area(floor)
        if (area(floor) > 1)
          pins.push({
            layer,
            mode: 'underside',
            position: center(floor, bottom),
            title: 'Exposed floor',
            detail: sqft(area(floor)),
          })
      }
    }
    const above = parts.filter(
      (p) => p.order === c.order + 1 || (p.role === 'attic' && p.order > c.order + 1),
    )
    let surface = shape,
      skin = conditioned ? cuts.ceiling(c, shape) : []
    for (const d of above) {
      if (d.seat) {
        if (d.seat !== c.height) continue
        surface = minus(surface, d.shape)
        skin = minus(skin, d.shape)
        continue
      }
      if (!flat(c) || Math.abs(d.bottom - c.height(0, 0)) > eps) continue
      const covered = clip(skin, d.shape)
      surface = minus(surface, d.shape)
      if (!skin.length || !covered.length) continue
      skin = minus(skin, covered)
      if (!d.conditioned) {
        const material = d.role === 'attic' ? 'ToAttic' : d.role === 'garage' ? 'ToGarage' : 'OuterWall'
        shell
          .group(layer, 'Ceiling below ' + d.role)
          .plate(material, covered, (x, y) => [x, y, c.height(x, y)])
        if (d.role === 'attic') state.flat += area(covered)
      }
    }
    if (basement) {
      if (skin.length)
        shell.group(layer, 'Uncovered foundation').plate('OuterWall', skin, (x, y) => [x, y, 0])
      continue
    }
    if (!surface.length) continue
    if (pitched.includes(c)) {
      capCells.push({
        ...c,
        shape: surface,
        base: c.top,
        bottom: c.top,
        conditioned: false,
        layer: 'Roof',
        role: 'attic',
      })
      shell.group(layer, 'Flat ceiling').plate('ToAttic', skin, (x, y) => [x, y, c.top])
      state.flat += area(skin)
      const lid = cuts.ceiling(c, surface)
      house.group('Roof', 'Ceiling').slab('Drywall', lid, c.top, c.top + BOARD)
      const flatAssembly = state.construction.flat
      if (c.conditioned)
        cavity(house, 'Roof', lid, () => c.top + BOARD, spansX(lid), flatAssembly, Math.min(1.25, flatAssembly.depthIn / 12), lid, 1.5)
    } else if (garage) {
      const { Y } = bounds(surface)
      const height = (x: number, y: number) => c.height(x, y) + 0.24 + (Y - y) * 0.083
      house.group('GarageRoof', 'Garage ceiling').slab('Chalk', cuts.ceiling(c, surface), c.top, c.top + 0.12)
      // Side cheeks close the low shed roof over the uncovered garage.
      edges(surface, (a, b) => {
        const p = point(a, c.top + 0.1),
          q = point(b, c.top + 0.1)
        house.quad('Chalk', p, q, point(b, height(...b)), point(a, height(...a)))
      })
      roof(state, c, surface, outline, skin, height)
    } else roof(state, c, surface, attic ? floors.get(c.order)! : outline, skin)
  }
  if (capCells.length) {
    const pitchedParts = gables(capCells)
    walls(state, pitchedParts)
    for (const c of pitchedParts) roof(state, c, c.shape, shapeOf(pitchedParts), [])
  }
  if (state.flat) {
    const cap = parts.find((p) => p.role === 'attic') ?? capCells[0]
    if (cap)
      pins.push({
        mode: 'top',
        layer: cap.layer,
        position: center(cap.shape, cap.bottom),
        title: 'Flat ceiling',
        detail: sqft(state.flat),
      })
  }
}

// A garage can have a lower ceiling than the house beside it. Extend the
// joist band down to that ceiling only within the actual overlap.
function fitDecks(cells: Cell[]) {
  return cells.flatMap((c) => {
    if (c.order <= 0 || c.role === 'attic' || c.role === 'open') return [c]
    let rest = c.shape
    const steps: Cell[] = []
    for (const lower of cells) {
      if (lower.order !== c.order - 1 || !flat(lower) || openSides(lower.role)) continue
      const bottom = lower.height(0, 0)
      if (bottom >= c.bottom - eps || c.bottom - bottom > 3) continue
      const shared = clip(rest, lower.shape)
      if (!shared.length) continue
      rest = minus(rest, shared)
      steps.push({ ...c, shape: shared, bottom })
    }
    return [...steps, ...(rest.length ? [{ ...c, shape: rest }] : [])]
  })
}

const DECK = 0.07
// Subfloor, joists and, where a room lies below, its ceiling. Insulation is drawn only under heated floors
// that meet a garage, an unconditioned space or the outdoors.
function floorPlatform(state: BuildState, cells: Cell[], layer: string, order: number, part: Shape, lo: number, base: number) {
  const { house, construction } = state
  const under = cells.filter((c) => c.order === order - 1)
  const over = (test: (c: Cell) => boolean) => clip(part, shapeOf(under.filter(test)))
  const slab = order === 0 ? minus(part, over((c) => c.role !== 'slab')) : []
  const h = house.group(layer, 'Floor structure')
  if (slab.length) h.slab('Floor', slab, lo, base, 'Chalk', 'Limewash')
  const framed = minus(part, slab)
  if (!framed.length) return
  h.slab('Floor', framed, base - DECK, base, 'Chalk', 'Sheathing')
  rim(house, 'Chalk', framed, () => lo, base - DECK - lo)
  const finished = over((c) => c.conditioned || c.role === 'garage')
  if (finished.length) h.slab('Drywall', finished, lo, lo + BOARD)
  const room = base - DECK - lo - BOARD
  const heated = clip(part, shapeOf(cells.filter((c) => c.order === order && c.conditioned)))
  const garage = clip(heated, over((c) => c.role === 'garage' && !c.conditioned))
  const cool = minus(clip(heated, over((c) => !c.conditioned && c.role !== 'garage' && !openSides(c.role))), garage)
  const exposed = minus(heated, garage, cool, over((c) => c.conditioned))
  const rest = minus(framed, garage, cool, exposed)
  const alongX = spansX(framed)
  for (const [shape, assembly, insulated] of [
    [garage, construction.garageFloor, true],
    [cool, construction.crawlFloor, true],
    [exposed, construction.exposedFloor, true],
    [rest, betweenFloors, false],
  ] as const) {
    const depth = Math.min(room, assembly.depthIn / 12)
    if (insulated) cavity(house, layer, shape, () => base - DECK - depth, alongX, assembly, depth)
    else cavity(house, layer, shape, () => base - DECK - depth, alongX, assembly, depth, [])
  }
}
const betweenFloors: Assembly = {
  title: 'Floor', framing: 'joist', depthIn: 9.25, spacingIn: 16, insulation: null, solid: false,
  framingText: '2×10 joists, 16 in on center (illustrative)', insulationText: '',
  recorded: { framing: false, insulation: false }, note: '', link: { subsection: 'floors' },
}

function atticFloor(state: BuildState, layer: string, cells: Cell[], shape: Shape, base: number) {
  const { house } = state
  const assembly = state.construction.flat
  const depth = Math.min(1.25, assembly.depthIn / 12)
  house.group(layer, 'Attic floor').slab('Drywall', shape, base, base + BOARD)
  rim(house, 'Lumber', shape, () => base + BOARD, Math.max(0.385, depth))
  // Members run with the slope above, across the ridge.
  const uphill = (c: Cell) => Math.abs(c.height(1, 0) - c.height(0, 0)) > Math.abs(c.height(0, 1) - c.height(0, 0))
  for (const alongX of [true, false]) {
    const group = cells.filter((c) => (flat(c) ? spansX(c.shape) : uphill(c)) === alongX)
    const part = clip(shape, shapeOf(group))
    const heated = clip(part, shapeOf(state.cells.filter((c) => c.conditioned && Math.abs(c.top - base) < 0.4)))
    cavity(house, layer, part, () => base + BOARD, alongX, assembly, depth, heated, 1.5)
  }
}

function floorDecks(state: BuildState, cells: Cell[], cuts: AccessCuts) {
  const { house } = state
  for (const layer of new Set(cells.map((c) => c.layer))) {
    const parts = cells.filter((c) => c.layer === layer && !c.seat && c.role !== 'open')
    for (const base of new Set(parts.map((c) => c.base))) {
      const at = parts.filter((c) => c.base === base)
      const c = at[0],
        shape = merge(...at.map((c) => cuts.deck(c)))
      const { role, order } = c
      const h = house.group(layer, 'Floor structure')
      if (order < 0) {
        if (role === 'slab') h.slab('Concrete', shape, -0.64, -0.005)
        else h.slab(role === 'crawl' ? 'Gravel' : 'Concrete', shape, base - 0.22, base)
      } else if (role === 'attic') atticFloor(state, layer, at, shape, base)
      else if (openSides(role)) h.slab('Stone', shape, c.base - 0.46, c.base, 'Concrete')
      else if (role === 'garage') {
        h.slab('Garage', shape, base - 0.63, base - 0.01, 'Concrete')
      } else {
        for (const bottom of new Set(at.map((p) => p.bottom))) {
          const part = merge(...at.filter((p) => p.bottom === bottom).map((c) => cuts.deck(c)))
          floorPlatform(state, cells, layer, order, part, order === 0 ? base - 0.63 : bottom, base)
        }
        edges(shape, (a, b) => h.beam('Fascia', point(a, base - 0.1), point(b, base - 0.1), 0.12, 0.18))
      }
    }
  }
}
export function buildModel(project: Project, construction: Construction = readConstruction(null)) {
  const warnings = new Set<string>()
  const plan = readPlan(project, warnings)
  const { box, shape } = plan
  for (const c of plan.parts) {
    if (c.order === 0 && !plan.parts.some((p) => p.order < 0))
      warnings.add('No foundation is drawn. The lowest floor is shown against the ground.')
    if (
      !flat(c) &&
      plan.parts.some(
        (other) =>
          other.role !== 'attic' &&
          other.order === c.order + 1 &&
          clip(c.shape, other.shape).length &&
          Math.max(...span(c)) > other.bottom + eps,
      )
    )
      warnings.add(
        'An upper footprint overlaps a sloped ceiling. Verify the roof and upper floor elevations in the field.',
      )
  }
  const state: BuildState = {
    construction,
    cells: [],
    house: new Mesh(),
    shell: new Mesh(),
    pins: [],
    used: new Map(),
    warnings,
    assumedBays: 0,
    shared: 0,
    overGarage: 0,
    overCrawl: 0,
    flat: 0,
    contacts: new Map(),
    exposed: 0,
  }
  const { house, shell, pins } = state
  const parts = fitDecks(alignAttics(plan.parts, warnings))
  const attic = parts.filter((c) => c.role === 'attic')
  if (!parts.length) throw new Error('Draw a floor before switching to 3D.')
  state.cells = parts
  const cuts = accessFeatures(state, parts)
  floorDecks(state, parts, cuts)
  supports(state, parts)
  walls(state, parts)
  horizontal(state, parts, shape, cuts)
  const openings = project.floors
    .flatMap((f) => f.entities)
    .filter((e) => ['door', 'window', 'skylight'].includes(e.type))
  const missed = openings.filter((e) => !state.used.has(e))
  if (missed.length)
    warnings.add(
      missed.length +
        ' mapped opening(s) could not be placed on an exposed wall or roof. Check their hosts in Plans.',
    )
  if ([...house.batches.values()].some((b) => b.layer === 'Site'))
    warnings.add('Entry paths, paving and grade are inferred from the front openings.')
  if (state.assumedBays)
    warnings.add(
      'An overhead garage door and approach are illustrative. They are excluded from the mapped door count.',
    )
  const metrics = calculateProjectMetrics(project)
  const floors = sortFloorsByPresetOrder(project.floors)
  const layers: { id: string; name: string; icon: string; size: string; groups: string[]; order: number; rows: string[][]; plan?: number; detail: string }[] = [],
    shifts: Record<string, number> = {}
  const roofNames = [
    ...new Set(
      [...house.batches.values()]
        .map((b) => b.layer)
        .filter((l) => l === 'Roof' || l.endsWith('Roof') || l.startsWith('Cover')),
    ),
  ]
  roofNames.sort((a, b) => Number(b === 'Roof') - Number(a === 'Roof'))
  const order = Math.max(0, ...parts.map((c) => c.order))
  const roofRows: string[][] = []
  const lights = openings.filter((o) => o.type === 'skylight' && state.used.has(o))
  if (lights.length) {
    roofRows.push(['Skylights', String(lights.length)])
    if (lights.every((e) => e.width === lights[0].width && e.height === lights[0].height))
      roofRows.push(['Unit size', lights[0].width + ' × ' + lights[0].height + ' ft'])
  }
  const slopes = parts.filter((c) => c.role === 'story' && !flat(c))
  if (slopes.length)
    roofRows.push([
      'High ceiling',
      num(Math.max(...slopes.flatMap((c) => span(c).map((h) => h - c.base)))) + ' ft',
    ])
  if (attic.length) {
    const main = attic.slice().sort((a, b) => area(b.shape) - area(a.shape))[0]
    const b = bounds(main.shape)
    const pin = {
      layer: 'roof',
      title: 'Attic roof',
      detail: main.seat && !main.raised ? 'Follows ceiling' : 'Illustrative profile',
      position: center(main.shape, main.height(b.cx, b.cy) + 0.42),
    }
    pins.push({ ...pin, mode: 'layer' }, { ...pin, mode: 'rear' })
  }
  if (roofNames.length)
    layers.push({
      id: 'roof',
      name: 'Roof',
      icon: 'roof',
      size: '',
      groups: roofNames,
      order: order + 1,
      rows: roofRows,
      detail:
        'The roof follows mapped ceiling profiles where available. Gables, valleys, low covers and exterior finishes are illustrative.',
    })
  for (const key of roofNames)
    shifts[key] = key === 'Roof' ? order * 12 + 10 : key === 'GarageRoof' ? 6 : Number(key.slice(5).replace('Roof', '')) * 12 + 6
  const groups = [...new Set(parts.map((p) => p.layer))]
  for (const key of groups) {
    const zones = parts.filter((p) => p.layer === key),
      c = zones[0],
      p = shapeOf(zones)
    const title = isLevelAttic(c) ? 'Attic beside ' + levelName(c.floor.name) : (names[key] ?? (c.floor.name.trim() || 'Floor'))
    const b = bounds(p),
      top = Math.max(...zones.flatMap(span)),
      size = sqft(area(p))
    const { role } = c,
      garage = role === 'garage',
      below = c.order < 0
    const label =
      key === 'Story0' && /^1ST FLOOR$/i.test(title)
        ? 'First floor'
        : key === 'Story1' && /^2ND FLOOR$/i.test(title)
          ? 'Second floor'
          : title
    const heated = area(shapeOf(zones.filter((a) => a.conditioned)))
    const rows = [['Footprint', size]]
    if (role === 'open') rows.push(['Added floor area', '0 ft²'])
    else if (heated || role === 'story') rows.push(['Conditioned', sqft(heated)])
    if (role === 'attic') {
      const matched = area(shapeOf(zones.filter((d) => d.seat && !d.raised)))
      if (matched) rows.push(['Follows ceiling', sqft(matched)])
      const tall = area(shapeOf(zones.filter((d) => d.raised)))
      if (tall) rows.push(['Above sloped ceiling', sqft(tall)])
    }
    const contact = state.contacts.get(key)
    if (contact?.overGarage) rows.push(['Above garage', sqft(contact.overGarage)])
    if (contact?.exposed) rows.push(['Exposed floor', sqft(contact.exposed)])
    const cathedral = zones.filter((v) => v.source.metadata.ceilingType?.startsWith('cathedral'))
    if (cathedral.length) rows.push(['Cathedral wing', sqft(area(shapeOf(cathedral)))])
    const placed = openings.filter((e) => state.used.get(e) === key)
    for (const kind of ['window', 'door']) {
      const count = placed.filter((e) => e.type === kind).length
      if (count) rows.push([kind === 'window' ? 'Windows' : 'Doors', String(count)])
    }
    const footprints = plan.zones.filter((v) => v.layer === key).sort((a, b) => area(b.shape) - area(a.shape))
    if (
      role === 'attic' &&
      footprints.length > 1 &&
      !zones.some((d) => d.seat) &&
      area(footprints[0].shape) <= area(p)
    ) {
      rows.push(
        ['Main attic', sqft(area(footprints[0].shape))],
        ['Extensions', sqft(area(p) - area(footprints[0].shape))],
      )
    }
    if (!below && role !== 'attic') rows.push(['Peak height', num(top - c.base) + ' ft'])
    if (role === 'crawl' || role === 'basement') rows.push(['Clear height', num(-c.base - 0.63) + ' ft'])
    if (garage) {
      rows.push(['Below living space', sqft(state.overGarage)])
      const above = shapeOf(parts.filter((v) => v.order === c.order + 1))
      rows.push(['Below low roof', sqft(area(minus(p, above)))])
    }
    const n = floors.indexOf(c.floor)
    layers.push({
      id: key,
      name: label,
      icon: isLevelAttic(c) ? 'attic' : (icons[key] ?? 'layers'),
      size: role === 'open' ? '' : num(area(p)),
      groups: [key],
      order: c.order,
      rows,
      plan: n,
      detail:
        role === 'open'
          ? 'Open to the room below. Upper windows stay on this level. The floor below supplies the measured height and volume.'
          : openSides(role)
            ? 'Open sides with illustrative supports. The adjoining house wall remains exposed to outdoors.'
            : role === 'knee'
              ? 'A low cavity beyond the knee wall. The higher edge faces the adjoining room where possible.'
              : role === 'sunroom'
                ? 'Glazed enclosure. Only openings placed on the plan count as measured windows.'
                : role === 'attic'
                  ? 'Vaults follow the ceiling below. Roof shapes and attic space above Slope and Flat areas are illustrative.'
                  : garage
                    ? 'The garage floor and exterior finish are illustrative. See the thermal view for its shared surfaces.'
                    : below
                      ? 'Foundation depths follow the plan. Footings, wall thickness and grade are illustrative.'
                      : 'Use Plans to compare this layer with the 2D layout. Shared edges between adjoining areas are open.',
    })
    shifts[key] = below ? -8 : c.order * 12
    const pos: Vector = [b.cx, b.Y, (c.base + top) / 2]
    const labelDetail = role === 'open' ? 'Open to below' : size
    pins.push({ layer: key, mode: 'exploded', position: pos, title: label, detail: labelDetail })
    if (!below && !garage && footprints.length > 1) {
      for (const [i, f] of footprints.slice(0, 6).entries()) {
        const { w, d } = bounds(f.shape)
        const title =
          f.source.metadata.shapeType === 'bumpout'
            ? 'Window bay'
            : f.source.metadata.ceilingType?.startsWith('cathedral')
              ? 'Cathedral wing'
              : i
                ? 'Extension'
                : role === 'attic'
                  ? 'Main attic'
                  : 'Main block'
        pins.push({
          layer: key,
          mode: 'layer',
          position: center(f.shape, f.base + 0.5),
          title,
          detail:
            Math.abs(w * d - area(f.shape)) < eps ? num(w) + ' × ' + num(d) + ' ft' : sqft(area(f.shape)),
        })
      }
    } else
      pins.push({ layer: key, mode: 'layer', position: center(p, c.base), title: label, detail: labelDetail })
    if (garage)
      pins.push({
        layer: key,
        mode: 'front',
        position: pos,
        title: label,
        detail: size + (heated ? '' : ' · unconditioned'),
      })
    if (below)
      pins.push({ layer: key, mode: 'below', position: center(p, c.base), title: label, detail: labelDetail })
    if (role === 'crawl' && state.overCrawl)
      pins.push({
        layer: key,
        mode: 'underside',
        position: center(p, 0),
        title: 'Over crawlspace',
        detail: sqft(state.overCrawl),
      })
  }
  layers.sort((a, b) => b.order - a.order)
  const drawn = [...house.batches.values()]
  const assemblies = assemblyPlaces.flatMap((place) => {
    const assembly = construction[place]
    const names = [framingName(assembly), insulationName(assembly)]
    const groups = new Set(drawn.filter((b) => names.includes(b.name)).map((b) => b.layer))
    if (!groups.size) return []
    return [{
      place,
      title: assembly.title,
      framing: assembly.framingText,
      insulation: assembly.insulationText,
      material: assembly.insulation?.material ?? null,
      recorded: assembly.recorded,
      note: assembly.note,
      link: assembly.link,
      names,
      layers: layers.filter((l) => l.groups.some((g) => groups.has(g))).map((l) => l.id),
    }]
  })
  if (assemblies.some((a) => !a.recorded.framing || !a.recorded.insulation))
    warnings.add(
      'Framing or insulation marked “assumed” has not been entered in the audit. It is drawn as 2×6 lumber at 24 in on center with 6 in fiberglass batts.',
    )
  const garageCells = parts.filter((c) => c.role === 'garage'),
    garage = shapeOf(garageCells)
  const over = clip(garage, shapeOf(parts.filter((c) => c.order > 0 && c.role === 'story' && c.conditioned)))
  if (state.overGarage && over.length) {
    const b = bounds(over),
      upper = parts.find((p) => p.order === garageCells[0].order + 1 && clip(p.shape, over).length)
    if (upper) {
      const x = bounds(upper.shape).cx
      pins.push(
        {
          layer: upper.layer,
          mode: 'front',
          position: [x, b.Y, upper.base + 3.5],
          title: 'Over the garage',
          detail: sqft(state.overGarage) + ' of living space',
        },
        {
          layer: upper.layer,
          mode: 'underside',
          position: center(over, upper.bottom),
          title: 'Over garage',
          detail: sqft(state.overGarage) + ' of upper floor',
        },
      )
    }
  }
  for (const c of parts)
    if (c.source.metadata.shapeType === 'bumpout')
      pins.push({
        layer: c.layer,
        mode: 'rear',
        position: center(c.shape, c.base + 4),
        title: 'Window bay',
        detail: sqft(area(c.shape)),
      })
  const orient = sideNames.indexOf(project.orientation)
  const outside = [
    ...new Set(
      parts
        .filter(
          (c) =>
            !c.conditioned &&
            c.role !== 'story' &&
            c.role !== 'open' &&
            c.role !== 'slab' &&
            !parts.some((o) => o.role === c.role && o.conditioned),
        )
        .map((c) => (isLevelAttic(c) ? names.Attic : names[c.layer]).toLowerCase()),
    ),
  ]
  const description = outside.length
    ? 'The ' +
      new Intl.ListFormat('en-US').format(outside) +
      (outside.length === 1 ? ' sits' : ' sit') +
      ' outside the conditioned space.'
    : 'The model follows your current layout. Check Model notes for inferred details.'
  const openingCounts = ['window', 'door', 'skylight'].map(
    (type) => openings.filter((e) => e.type === type).length,
  )
  const title = project.projectName.trim() || 'Home Layout'
  const grade = minus(
    shapeOf(garageCells.filter((c) => c.order === 0)),
    shapeOf(parts.filter((c) => c.order < 0 && c.role !== 'slab')),
  )
  const data = {
    title,
    description,
    box,
    grade,
    assemblies,
    front: directions[orient] ?? project.orientation,
    orient,
    counts: openingCounts,
    pins,
    layers,
    shifts,
    area: sqft(metrics.conditionedAreaFt2),
    volume: num(metrics.volumeFt3) + ' ft³',
    flat: sqft(state.flat),
    overGarage: sqft(state.overGarage),
    overCrawl: sqft(state.overCrawl),
    exposed: sqft(state.exposed),
    shared: sqft(state.shared),
    warnings: [...warnings],
    floorNames: floors.map((f) => f.name),
    active: Math.max(
      0,
      floors.findIndex((f) => f.id === project.activeFloorId),
    ),
    garageBounds: garage.length ? bounds(garage) : null,
    materials: [...new Set([...shell.batches.values()].map((b) => b.mat))],
    sections: parts.map((c) => ({
      layer: c.layer,
      shape: c.shape,
      h: c.base,
      order: c.order,
      role: c.role,
      followsCeiling: Boolean(c.seat && !c.raised),
      top: [c.height(0, 0), c.height(1, 0) - c.height(0, 0), c.height(0, 1) - c.height(0, 0)],
      ...(c.raised && c.seat ? { ceiling: [c.seat(0, 0), c.seat(1, 0) - c.seat(0, 0), c.seat(0, 1) - c.seat(0, 0)] } : {}),
    })),
    hasEnvelope: shell.batches.size > 0,
  }
  return {
    data,
    house: glb(house, [box.cx, box.cy], title),
    thermal: data.hasEnvelope ? glb(shell, [box.cx, box.cy], title + ' · Thermal boundary') : null,
  }
}
