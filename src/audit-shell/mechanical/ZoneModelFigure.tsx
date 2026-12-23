import { useMemo } from 'react'
import { spaceKey, spaceOutline, zoneLabel, type ConditionedSpace, type ZoneAllocation } from '../../domain/hvac/zones'
import { merge, polygon, type Point, type Shape } from '../../model3d/geometry'
import type { MapEntity, Project } from '../../types'
import { areaText } from './mechanicalPresentation'

const HEIGHT = 5, GAP = 9, COS = Math.cos(Math.PI / 6), SIN = 0.5
const iso = ([x, y]: Point, z: number): Point => [(x - y) * COS, (x + y) * SIN - z]
const path = (points: Point[]) => points.map(([x, y], index) => `${index ? 'L' : 'M'}${x.toFixed(2)} ${y.toFixed(2)}`).join('') + 'Z'
interface Face { d: string; depth: number; kind: 'inner' | 'outer' | 'glass'; light: number }

// Walls whose outside faces the viewer are drawn last; the rest show their inside behind the floor.
function extrude(shape: Shape, z: number): Face[] {
  return shape.flatMap(rings => rings.flatMap(ring => {
    const signed = ring.reduce((sum, [x, y], i) => { const [u, v] = ring[(i + 1) % ring.length]; return sum + x * v - u * y }, 0)
    return ring.flatMap((a, i): Face[] => {
      const b = ring[(i + 1) % ring.length]
      if (Math.hypot(b[0] - a[0], b[1] - a[1]) < 0.01) return []
      const sign = Math.sign(signed), normal: Point = [(b[1] - a[1]) * sign, -(b[0] - a[0]) * sign]
      const outer = normal[0] + normal[1] > 0
      return [{ d: path([iso(a, z), iso(b, z), iso(b, z + HEIGHT), iso(a, z + HEIGHT)]), depth: (a[0] + a[1] + b[0] + b[1]) / 2,
        kind: outer ? 'outer' : 'inner', light: Math.abs(normal[0]) > Math.abs(normal[1]) ? 1 : 0 }]
    })
  }))
}
function glass(entity: MapEntity, z: number): Face | null {
  const edge = entity.metadata.edge, half = Math.abs(entity.width) / 2, { x, y } = entity
  if (edge !== 'bottom' && edge !== 'right') return null
  const [a, b]: [Point, Point] = edge === 'bottom' ? [[x - half, y], [x + half, y]] : [[x, y - half], [x, y + half]]
  const [low, high] = entity.type === 'door' ? [0, 4.4] : [1.5, 4]
  return { d: path([iso(a, z + low), iso(b, z + low), iso(b, z + high), iso(a, z + high)]), depth: a[0] + a[1] + 1, kind: 'glass', light: 0 }
}

/** The saved conditioned spaces, stacked by level and colored by their assigned zone. */
export function ZoneModelFigure({ allocation, project, selected, onSelect }: {
  allocation: ZoneAllocation; project: Project; selected: string | null; onSelect: (zoneId: string) => void
}) {
  const model = useMemo(() => {
    const owner = new Map<string, typeof allocation.zones[number]>()
    for (const zone of allocation.zones) for (const space of zone.spaces) if (!owner.has(spaceKey(space))) owner.set(spaceKey(space), zone)
    const floors = allocation.layout.floors.filter(floor => floor.spaces.length)
    const all = floors.flatMap(floor => floor.spaces.flatMap(space => spaceOutline(space.entity)))
    if (!all.length) return null
    const depth = (Math.max(...all.map(p => p.x + p.y)) - Math.min(...all.map(p => p.x + p.y))) * SIN
    const rise = depth * 0.62 + HEIGHT + GAP
    const outline = (spaces: ConditionedSpace[]) => merge(...spaces.map(space => polygon(spaceOutline(space.entity).map(({ x, y }): Point => [x, y]))))
    const levels = floors.map((floor, index) => {
      const z = index * rise, groups = new Map<string, ConditionedSpace[]>()
      for (const space of floor.spaces) {
        const key = owner.get(spaceKey(space))?.zone.id ?? ''
        groups.set(key, [...(groups.get(key) ?? []), space])
      }
      const openings = project.floors.find(item => item.id === floor.id)?.entities.filter(item => item.type === 'window' || item.type === 'door') ?? []
      return { id: floor.id, name: floor.name, groups: [...groups].map(([id, spaces]) => {
        const shape = outline(spaces), zone = allocation.zones.find(item => item.zone.id === id)
        return { id, zone, plate: shape.flatMap(rings => rings.map(ring => path(ring.map(p => iso(p, z))))).join(''),
          rooms: spaces.map(space => path(spaceOutline(space.entity).map(({ x, y }) => iso([x, y], z)))), faces: extrude(shape, z) }
      }), glass: openings.flatMap(item => glass(item, z) ?? []) }
    })
    const points = floors.flatMap((floor, index) => floor.spaces.flatMap(space => spaceOutline(space.entity).flatMap(({ x, y }) =>
      [iso([x, y], index * rise), iso([x, y], index * rise + HEIGHT)])))
    const xs = points.map(p => p[0]), ys = points.map(p => p[1])
    const box = [Math.min(...xs) - 2, Math.min(...ys) - 2, Math.max(...xs) - Math.min(...xs) + 4, Math.max(...ys) - Math.min(...ys) + 4]
    return { levels, box }
  }, [allocation, project])
  if (!model) return null
  const names = (zone: typeof allocation.zones[number]) => allocation.layout.floors.filter(floor =>
    zone.spaces.some(space => space.floorId === floor.id)).map(floor => floor.name.toLowerCase().replace(/^./, letter => letter.toUpperCase())).join(' + ')
  return <figure className="audit-zone-figure">
    <ul>{allocation.zones.map(zone => <li key={zone.zone.id}><button type="button" aria-pressed={selected === zone.zone.id} onClick={() => onSelect(zone.zone.id)}>
      <i style={{ background: zone.color }} data-dashed={zone.dashed} aria-hidden="true" />
      <span><strong>{zoneLabel(zone.number)}</strong><span>{names(zone) || 'No mapped spaces'}</span>{zone.spaces.length > 0 && <span>{areaText(zone.areaFt2)}</span>}</span></button></li>)}
      {allocation.zones.length > 0 && allocation.assignedAreaFt2 < allocation.layout.totalAreaFt2 - 0.5 && <li><div><i aria-hidden="true" />
        <span><strong>Not zoned</strong><span>{areaText(allocation.layout.totalAreaFt2 - allocation.assignedAreaFt2)}</span></span></div></li>}
    </ul>
    <svg viewBox={model.box.map(value => value.toFixed(1)).join(' ')} role="img" aria-label="Conditioned levels from Home Layout, colored by assigned zone">
      {model.levels.map(level => <g key={level.id}>
        {level.groups.map(group => <g key={group.id} style={{ '--zone-color': group.zone?.color ?? '#9aa3a8' } as React.CSSProperties}
          className={selected && group.id !== selected ? 'is-muted' : undefined} onClick={() => { if (group.id) onSelect(group.id) }}>
          <path className="zone-plate" d={group.plate} />
          {group.rooms.map((d, index) => <path key={index} className="zone-room" d={d} />)}
          {group.faces.filter(face => face.kind === 'inner').map((face, index) => <path key={index} className="zone-inner" d={face.d} />)}
        </g>)}
        {level.groups.flatMap(group => group.faces.filter(face => face.kind === 'outer').map(face => ({ face, group })))
          .sort((a, b) => a.face.depth - b.face.depth).map(({ face, group }, index) => <g key={index}
            style={{ '--zone-color': group.zone?.color ?? '#9aa3a8' } as React.CSSProperties} className={selected && group.id !== selected ? 'is-muted' : undefined}
            onClick={() => { if (group.id) onSelect(group.id) }}><path className="zone-outer" d={face.d} data-light={face.light} /></g>)}
        {level.glass.map((face, index) => <path key={index} className="zone-glass" d={face.d} />)}
      </g>)}
    </svg>
    {!allocation.zones.length && <figcaption>Conditioned levels from Home Layout. Add a zone to assign these spaces.</figcaption>}
  </figure>
}
