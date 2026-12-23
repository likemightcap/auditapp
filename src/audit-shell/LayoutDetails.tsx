import { useMemo } from 'react'
import { sortFloorsByPresetOrder } from '../constants/floors'
import { windowFrame, windowGlazing, doorType, frameChoices, glazingChoices, doorTypeChoices, labelFor } from '../shared/openings'
import type { MapEntity, Project } from '../types'
import { calculateProjectDetailsReport } from '../utils/calculations'
import { formatMeasurement } from './fields/measurementFormatting'

const area = (value: number) => `${formatMeasurement(value, 'area')} ft²`
const feet = (value: number) => `${formatMeasurement(Math.abs(value), 'length')}′`
const directions: Record<string, string> = { N: 'North', NE: 'Northeast', E: 'East', SE: 'Southeast', S: 'South', SW: 'Southwest', W: 'West', NW: 'Northwest' }

function ceiling(entity: MapEntity) {
  const { ceilingType: type = 'standard', standardHeightFt, lowHeightFt, highHeightFt } = entity.metadata
  if (type === 'none') return 'None'
  if (type === 'standard') return feet(Number(standardHeightFt ?? 8))
  return `${feet(Number(lowHeightFt ?? 8))} – ${feet(Number(highHeightFt ?? 12))}`
}

/** Read-only views of what the saved layout already records. Editing stays in Home Layout. */
export function LayoutDetails({ project, view }: { project: Project; view: 'levels' | 'dimensions' | 'openings' }) {
  const report = useMemo(() => calculateProjectDetailsReport(project), [project])
  const floors = useMemo(() => sortFloorsByPresetOrder(project.floors), [project])
  if (view === 'levels') return <ul className="audit-level-list">{floors.map(floor => {
    const detail = report.floorBreakdown.find(item => item.floorId === floor.id)
    const count = (type: MapEntity['type']) => floor.entities.filter(item => item.type === type).length
    return <li key={floor.id}><div><strong>{floor.name || 'Unnamed level'}</strong>
      <span>{floor.unconditioned ? 'Unconditioned level' : 'Conditioned level'}</span></div>
      <dl>
        <div><dt>Total</dt><dd>{area(detail?.totalAreaFt2 ?? 0)}</dd></div>
        <div><dt>Conditioned</dt><dd>{area(detail?.conditionedAreaFt2 ?? 0)}</dd></div>
        <div><dt>Areas</dt><dd>{detail?.rectangles.length ?? 0}</dd></div>
        <div><dt>Windows</dt><dd>{count('window')}</dd></div>
        <div><dt>Doors</dt><dd>{count('door')}</dd></div>
      </dl></li>
  })}</ul>
  if (view === 'dimensions') return <div className="audit-layout-tables">{floors.map(floor => {
    const rooms = report.floorBreakdown.find(item => item.floorId === floor.id)?.rectangles ?? []
    return <section key={floor.id}><h3>{floor.name || 'Unnamed level'}</h3>
      {rooms.length ? <table><thead><tr><th scope="col">Area</th><th scope="col">Width × height</th><th scope="col">Ceiling</th><th scope="col">Size</th></tr></thead>
        <tbody>{rooms.map(room => {
          const entity = floor.entities.find(item => item.id === room.id)
          return <tr key={room.id}><th scope="row">{room.label || room.name}{!room.conditioned && <small>Unconditioned</small>}</th>
            <td>{entity ? `${feet(entity.width)} × ${feet(entity.height)}` : '–'}</td>
            <td>{entity && !floor.unconditioned ? ceiling(entity) : '–'}</td><td>{area(room.areaFt2)}</td></tr>
        })}</tbody></table> : <p>No measured areas on this level.</p>}
    </section>
  })}</div>
  const entities = new Map(project.floors.flatMap(floor => floor.entities.map(entity => [`${floor.id}/${entity.id}`, entity] as const)))
  const sides = report.openingsBySide.filter(side => side.totalCount)
  const skylights = floors.flatMap(floor => floor.entities.filter(item => item.type === 'skylight').map(item => ({ item, floor })))
  return <div className="audit-layout-tables">
    {!sides.length && !skylights.length && <p>No windows, doors or skylights are placed in the saved layout.</p>}
    {sides.map(side => <section key={side.side}><h3>{directions[side.side]} <span>{side.windowCount} windows · {side.doorCount} doors · {area(side.totalAreaFt2)}</span></h3>
      <table><thead><tr><th scope="col">Opening</th><th scope="col">Level</th><th scope="col">Size</th><th scope="col">Type</th></tr></thead>
        <tbody>{side.openings.map(opening => {
          const entity = entities.get(`${opening.floorId}/${opening.id}`)
          const type = !entity ? undefined : opening.kind === 'window'
            ? [labelFor(glazingChoices, windowGlazing(entity)), labelFor(frameChoices, windowFrame(entity))].filter(Boolean).join(', ')
            : labelFor(doorTypeChoices, doorType(entity))
          return <tr key={`${opening.floorId}/${opening.id}`}><th scope="row">{opening.kind === 'window' ? 'Window' : 'Door'}</th><td>{opening.floorName}</td>
            <td>{feet(opening.widthFt)} × {feet(opening.heightFt)}</td><td>{type || 'Type not set'}</td></tr>
        })}</tbody></table></section>)}
    {skylights.length > 0 && <section><h3>Skylights</h3><table><thead><tr><th scope="col">Opening</th><th scope="col">Level</th><th scope="col">Size</th></tr></thead>
      <tbody>{skylights.map(({ item, floor }) => <tr key={item.id}><th scope="row">Skylight</th><td>{floor.name}</td><td>{feet(item.width)} × {feet(item.height)}</td></tr>)}</tbody></table></section>}
  </div>
}
