import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { AuditJob } from '../domain/audit/model'
import { applyZoneSpaces, layoutSpaces, spaceKey, spaceOutline, zoneAllocation, zoneLabel, zoneStyle,
  type ConditionedSpace, type SpaceRef } from '../domain/hvac/zones'
import { IndexedDbAuditRepository } from '../repositories/IndexedDbAuditRepository'
import { AuditRepositoryError } from '../repositories/AuditRepository'
import { useEditor } from '../state/EditorContext'
import { takeZoneFocus } from './focus'
import styles from './zone-layer.css?inline'

interface DraftZone { id: string; spaces: SpaceRef[]; isNew: boolean }
interface Draft { zones: DraftZone[]; activeId: string | null }
type Point = { x: number; y: number }
const points = (outline: Point[]) => outline.map(point => `${point.x},${point.y}`).join(' ')
const area = (value: number) => `${Math.round(value).toLocaleString('en-US')} sq ft`
const bounds = (outline: Point[]) => {
  const xs = outline.map(point => point.x), ys = outline.map(point => point.y)
  return { minX: Math.min(...xs), minY: Math.min(...ys), maxX: Math.max(...xs), maxY: Math.max(...ys) }
}
// Same dimming as the map's selection focus view.
const FOCUS_DIM = 'rgba(11, 22, 40, 0.42)'

function ZoneBand({ id, outline, color, dashed, zoom, inset, width }: {
  id: string; outline: Point[]; color: string; dashed: boolean; zoom: number; inset: number; width: number
}) {
  // A stroke masked to the inside of the shape, starting `inset` screen pixels from its edge.
  const shape = points(outline)
  return <>
    <mask id={id}><polygon points={shape} fill="white" />
      <polygon points={shape} fill="none" stroke="black" strokeWidth={(inset * 2) / zoom} strokeLinejoin="miter" /></mask>
    <polygon points={shape} fill="none" stroke={color} strokeWidth={((inset + width) * 2) / zoom} mask={`url(#${id})`}
      strokeDasharray={dashed ? `${10 / zoom} ${6 / zoom}` : undefined} strokeLinejoin="miter" />
  </>
}
function Badge({ x, y, zoom, color, number }: { x: number; y: number; zoom: number; color: string; number: number }) {
  return <g transform={`translate(${x + 13 / zoom}, ${y + 13 / zoom}) scale(${1 / zoom})`} pointerEvents="none">
    <circle r={8} fill={color} />
    <text className="hz-badge-text" textAnchor="middle" dominantBaseline="central">{number}</text>
  </g>
}

export function HvacZoneLayer() {
  const { state, dispatch, integration } = useEditor()
  const jobId = integration?.jobId ?? null
  const [host, setHost] = useState<HTMLElement | null>(null)
  const [job, setJob] = useState<AuditJob | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [draft, setDraft] = useState<Draft | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const repository = useRef<IndexedDbAuditRepository | null>(null)
  const draftRef = useRef<Draft | null>(null)
  const overlay = useRef<HTMLDivElement>(null)
  const project = state.project
  const camera = state.camera
  const activeFloor = project.floors.find(floor => floor.id === project.activeFloorId) ?? project.floors[0] ?? null

  useLayoutEffect(() => { setHost(document.querySelector<HTMLElement>('.main-stage .workspace-wrap')) }, [])
  useEffect(() => { draftRef.current = draft }, [draft])
  useEffect(() => {
    if (!jobId) return
    const repo = new IndexedDbAuditRepository()
    repository.current = repo
    let active = true
    repo.get(jobId).then(loaded => {
      if (!active) return
      if (!loaded) throw new Error('This audit job no longer exists.')
      setJob(loaded)
    }).catch(cause => { if (active) setLoadError(cause instanceof Error ? cause.message : 'HVAC zones could not be loaded.') })
    return () => { active = false; repo.close(); if (repository.current === repo) repository.current = null }
  }, [jobId])
  // Zone mode keeps the layout session busy so Return To Job cannot discard an uncommitted zone edit.
  useEffect(() => integration?.registerActivity('hvac-zones', () => draftRef.current !== null), [integration])
  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => setNotice(null), 3200)
    return () => clearTimeout(timer)
  }, [notice])

  const spaces = useMemo(() => layoutSpaces(project), [project])
  const saved = useMemo(() => job ? zoneAllocation(job, project) : null, [job, project])

  const enter = useCallback(async (focusId: string | null = null) => {
    const repo = repository.current
    if (!repo || !jobId) return
    setError(null)
    try {
      const latest = await repo.get(jobId)
      if (!latest) throw new Error('This audit job no longer exists.')
      setJob(latest)
      const zones: DraftZone[] = latest.hvacZones.map(zone => ({ id: zone.id, spaces: zone.spaces.map(space => ({ ...space })), isNew: false }))
      const activeId = focusId && zones.some(zone => zone.id === focusId) ? focusId : zones[0]?.id ?? null
      dispatch({ type: 'SET_SELECTION', selection: { kind: 'none' } })
      if (state.activeTool !== 'select') dispatch({ type: 'SET_TOOL', tool: 'select' })
      const next = { zones, activeId }
      draftRef.current = next
      setDraft(next)
    } catch (cause) {
      setNotice(cause instanceof Error ? cause.message : 'HVAC zones could not be opened.')
    }
  }, [dispatch, jobId, state.activeTool])

  const focusChecked = useRef(false)
  useEffect(() => {
    if (!job || !jobId || focusChecked.current) return
    focusChecked.current = true
    const focus = takeZoneFocus(jobId)
    if (focus) void enter(focus.zoneId)
  }, [enter, job, jobId])

  const exit = () => {
    draftRef.current = null
    setDraft(null)
    setError(null)
    integration?.observe(state.project)
  }
  const save = async () => {
    const repo = repository.current
    if (!draft || !repo || !jobId || saving) return
    setSaving(true); setError(null)
    try {
      const latest = await repo.get(jobId)
      if (!latest) throw new Error('This audit job no longer exists.')
      if (draft.zones.some(zone => !zone.isNew && !latest.hvacZones.some(item => item.id === zone.id)))
        throw new Error('A zone was removed in the HVAC section. Cancel and reopen zones to continue.')
      const kept = draft.zones.filter(zone => !zone.isNew || zone.spaces.length > 0)
      applyZoneSpaces(latest, kept.map(({ id, spaces: assigned }) => ({ id, spaces: assigned })), project)
      const stored = await repo.save(latest)
      setJob(stored)
      setNotice(stored.hvacZones.length ? 'Zones saved. They are ready in HVAC Zones.' : 'Zones saved.')
      exit()
    } catch (cause) {
      setError(cause instanceof AuditRepositoryError && cause.code === 'conflict'
        ? 'The audit changed elsewhere. Cancel, then reopen zones to load the latest version.'
        : cause instanceof Error ? cause.message : 'Zones could not be saved.')
    } finally { setSaving(false) }
  }

  const toggle = (space: ConditionedSpace) => setDraft(current => {
    if (!current?.activeId) return current
    const key = spaceKey(space)
    const owner = current.zones.find(zone => zone.spaces.some(item => spaceKey(item) === key))
    const zones = current.zones.map(zone => {
      const without = zone.spaces.filter(item => spaceKey(item) !== key)
      if (zone.id !== current.activeId) return { ...zone, spaces: without }
      return { ...zone, spaces: owner?.id === zone.id ? without : [...without, { floorId: space.floorId, objectId: space.objectId }] }
    })
    return { ...current, zones }
  })
  const addZone = () => setDraft(current => {
    if (!current || current.zones.some(zone => zone.isNew && !zone.spaces.length)) return current
    const created = { id: crypto.randomUUID(), spaces: [], isNew: true }
    return { zones: [...current.zones, created], activeId: created.id }
  })

  // Pan, pinch and tap handling while zone mode is active over the map.
  const pointers = useRef(new Map<number, Point>())
  const gesture = useRef<{ start: Point; last: Point; moved: boolean; target?: string | null
    distance?: number; zoom?: number; mid?: Point } | null>(null)
  const local = (event: React.PointerEvent) => {
    const rect = overlay.current!.getBoundingClientRect()
    return { x: event.clientX - rect.left, y: event.clientY - rect.top }
  }
  const onPointerDown = (event: React.PointerEvent<SVGSVGElement>) => {
    // Captured pointers retarget later events to the canvas, so the tapped space is read here.
    const target = (event.target as Element).closest('[data-space]')?.getAttribute('data-space') ?? null
    event.currentTarget.setPointerCapture(event.pointerId)
    const point = local(event)
    pointers.current.set(event.pointerId, point)
    const all = [...pointers.current.values()]
    if (all.length === 1) gesture.current = { start: point, last: point, moved: false, target }
    else if (all.length === 2) {
      const mid = { x: (all[0].x + all[1].x) / 2, y: (all[0].y + all[1].y) / 2 }
      gesture.current = { start: mid, last: mid, moved: true, mid,
        distance: Math.hypot(all[0].x - all[1].x, all[0].y - all[1].y), zoom: camera.zoom }
    }
  }
  const onPointerMove = (event: React.PointerEvent<SVGSVGElement>) => {
    if (!pointers.current.has(event.pointerId) || !gesture.current) return
    const point = local(event)
    pointers.current.set(event.pointerId, point)
    const all = [...pointers.current.values()]
    const current = gesture.current
    if (all.length >= 2 && current.distance && current.zoom && current.mid) {
      const mid = { x: (all[0].x + all[1].x) / 2, y: (all[0].y + all[1].y) / 2 }
      const distance = Math.hypot(all[0].x - all[1].x, all[0].y - all[1].y)
      dispatch({ type: 'PAN_CAMERA', dx: mid.x - current.mid.x, dy: mid.y - current.mid.y })
      dispatch({ type: 'ZOOM_CAMERA', nextZoom: current.zoom * distance / current.distance, pivot: mid })
      current.mid = mid
      return
    }
    if (!current.moved && Math.hypot(point.x - current.start.x, point.y - current.start.y) > 6) current.moved = true
    if (current.moved) dispatch({ type: 'PAN_CAMERA', dx: point.x - current.last.x, dy: point.y - current.last.y })
    current.last = point
  }
  const onPointerUp = (event: React.PointerEvent<SVGSVGElement>) => {
    const tapped = pointers.current.size === 1 && gesture.current && !gesture.current.moved ? gesture.current.target : null
    pointers.current.delete(event.pointerId)
    const remaining = [...pointers.current.values()]
    if (!remaining.length) gesture.current = null
    // After a pinch, continue as a one-finger pan from the remaining finger without a jump.
    else if (remaining.length === 1) gesture.current = { start: remaining[0], last: remaining[0], moved: true, target: null }
    if (!tapped || event.type !== 'pointerup') return
    const space = spaces.byKey.get(tapped)
    if (space) toggle(space)
  }
  useEffect(() => {
    const element = overlay.current
    if (!element || !draft) return
    const wheel = (event: WheelEvent) => {
      event.preventDefault()
      const rect = element.getBoundingClientRect()
      if (event.ctrlKey || event.metaKey) dispatch({ type: 'ZOOM_CAMERA', nextZoom: camera.zoom * Math.exp(-event.deltaY * 0.01),
        pivot: { x: event.clientX - rect.left, y: event.clientY - rect.top } })
      else dispatch({ type: 'PAN_CAMERA', dx: -event.deltaX, dy: -event.deltaY })
    }
    element.addEventListener('wheel', wheel, { passive: false })
    return () => element.removeEventListener('wheel', wheel)
  }, [camera.zoom, dispatch, draft])

  if (!integration || !host) return null
  const style = <style>{styles}</style>
  const transform = `translate(${camera.x}, ${camera.y}) scale(${camera.zoom})`
  const floorSpaces = spaces.floors.find(floor => floor.id === activeFloor?.id)?.spaces ?? []
  const hasFloors = project.floors.length > 0

  if (!draft) {
    const indicators = saved?.zones.flatMap(zone => zone.spaces.filter(space => space.floorId === activeFloor?.id)
      .map(space => ({ zone, space }))) ?? []
    return createPortal(<>
      {style}
      {indicators.length > 0 && <svg className="hz-indicators" aria-hidden="true">
        <g transform={transform}>
          {indicators.map(({ zone, space }, index) => {
            const outline = spaceOutline(space.entity)
            const box = bounds(outline)
            const badge = (box.maxX - box.minX) * camera.zoom > 44 && (box.maxY - box.minY) * camera.zoom > 30 &&
              space.entity.metadata.shapeType !== 'bumpout'
            return <g key={spaceKey(space)}>
              <ZoneBand id={`hz-band-${index}`} outline={outline} color={zone.color} dashed={zone.dashed}
                zoom={camera.zoom} inset={3} width={2} />
              {badge && <Badge x={box.minX} y={box.minY} zoom={camera.zoom} color={zone.color} number={zone.number} />}
            </g>
          })}
        </g>
      </svg>}
      {hasFloors && <div className="hz-launch" onPointerDown={event => event.stopPropagation()}>
        {notice && <p className="hz-notice" role="status">{notice}</p>}
        <button type="button" className="hz-zones-button" disabled={!job} onClick={() => { void enter() }}
          title={loadError ?? 'Add or edit HVAC zones'}
          aria-label={saved?.zones.length ? `HVAC zones: ${saved.zones.length}. Add or edit zones` : 'HVAC zones. Add a zone'}>
          ZONES
          {Boolean(saved?.zones.length) && <span className="hz-count">{saved?.zones.length}</span>}
        </button>
      </div>}
    </>, host)
  }

  const number = (id: string) => draft.zones.findIndex(zone => zone.id === id) + 1
  const owner = new Map<string, string>()
  for (const zone of draft.zones) for (const space of zone.spaces) owner.set(spaceKey(space), zone.id)
  const active = draft.zones.find(zone => zone.id === draft.activeId) ?? null
  const activeNumber = active ? number(active.id) : 0
  const activeStyle = zoneStyle(Math.max(1, activeNumber))
  const assigned = active ? active.spaces.map(space => spaces.byKey.get(spaceKey(space)))
    .filter((space): space is ConditionedSpace => Boolean(space)) : []
  const activeArea = assigned.reduce((sum, space) => sum + space.areaFt2, 0)
  const zonedArea = [...owner.keys()].reduce((sum, key) => sum + (spaces.byKey.get(key)?.areaFt2 ?? 0), 0)
  const byFloor = spaces.floors.map(floor => ({ floor, rooms: assigned.filter(space => space.floorId === floor.id) }))
    .filter(entry => entry.rooms.length)
  const canAdd = !draft.zones.some(zone => zone.isNew && !zone.spaces.length)

  return createPortal(<>
    {style}
    <div ref={overlay} className="hz-focus" role="region" aria-label="HVAC zone mode">
      <svg className="hz-canvas" onPointerDown={onPointerDown} onPointerMove={onPointerMove}
        onPointerUp={onPointerUp} onPointerCancel={onPointerUp}>
        <defs>
          <filter id="hz-glow" x="-20%" y="-20%" width="140%" height="140%">
            <feDropShadow dx="0" dy="0" stdDeviation={6 / camera.zoom} floodColor={activeStyle.color} floodOpacity="0.85" />
          </filter>
          {/* Every conditioned space on this floor is cut out of the dimming, like the map's selection focus. */}
          <mask id="hz-focus-mask" maskUnits="userSpaceOnUse" x={-1e5} y={-1e5} width={2e5} height={2e5}>
            <rect x={-1e5} y={-1e5} width={2e5} height={2e5} fill="white" />
            {floorSpaces.map(space => <polygon key={spaceKey(space)} points={points(spaceOutline(space.entity))} fill="black" />)}
          </mask>
        </defs>
        <g transform={transform}>
          <rect x={-1e5} y={-1e5} width={2e5} height={2e5} fill={FOCUS_DIM} mask="url(#hz-focus-mask)" />
          {floorSpaces.map(space => {
            const key = spaceKey(space)
            const zoneId = owner.get(key)
            const zoneNumber = zoneId ? number(zoneId) : 0
            const zone = zoneId ? zoneStyle(zoneNumber) : null
            const selected = Boolean(zoneId) && zoneId === active?.id
            const outline = spaceOutline(space.entity)
            const box = bounds(outline)
            const badge = zone && (box.maxX - box.minX) * camera.zoom > 44 && (box.maxY - box.minY) * camera.zoom > 30
            return <g key={key} data-space={key} className="hz-space">
              <polygon points={points(outline)} filter={selected ? 'url(#hz-glow)' : undefined}
                fill={selected ? `${zone!.color}38` : zone ? `${zone.color}1c` : 'rgba(255, 255, 255, 0.001)'}
                stroke={zone?.color ?? 'none'} strokeWidth={(selected ? 3.5 : 2) / camera.zoom}
                strokeDasharray={zone && !selected ? `${8 / camera.zoom} ${5 / camera.zoom}` : undefined} />
              {badge && <Badge x={box.minX} y={box.minY} zoom={camera.zoom} color={zone!.color} number={zoneNumber} />}
            </g>
          })}
        </g>
      </svg>
    </div>
    <div className="modal-backdrop modal-backdrop-docked hz-docked">
      <section className="rectangle-modal modal-panel-docked hz-panel" aria-label="HVAC zones editor"
        onPointerDown={event => event.stopPropagation()}>
        <h2>HVAC ZONES</h2>
        <div className="hz-zone-tabs" role="tablist" aria-label="HVAC zones">
          {draft.zones.map(zone => {
            const zoneNumber = number(zone.id)
            return <button key={zone.id} type="button" role="tab" aria-selected={zone.id === active?.id}
              aria-label={zoneLabel(zoneNumber)} style={{ '--zone-color': zoneStyle(zoneNumber).color } as React.CSSProperties}
              onClick={() => setDraft(current => current && { ...current, activeId: zone.id })}>{zoneNumber}</button>
          })}
          <button type="button" className="hz-new" disabled={!canAdd} onClick={addZone}
            title={canAdd ? 'Create the next numbered zone' : 'Assign spaces to the new zone first'}>+ NEW ZONE</button>
        </div>
        {active ? <>
          <div className="hz-panel-header" style={{ '--zone-color': activeStyle.color } as React.CSSProperties}>
            <span className="hz-swatch" data-dashed={activeStyle.dashed}>{activeNumber}</span>
            <div><strong>{zoneLabel(activeNumber)}</strong>
              <p>{active.isNew ? 'New zone · ' : ''}Tap conditioned spaces on any floor to add or remove them.</p></div>
          </div>
          <dl className="hz-stats">
            <div><dt>Conditioned area</dt><dd>{area(activeArea)}</dd></div>
            <div><dt>Share of home</dt><dd>{spaces.totalAreaFt2 ? `${Math.round(activeArea / spaces.totalAreaFt2 * 100)}%` : '—'}</dd></div>
            <div><dt>Spaces</dt><dd>{assigned.length}</dd></div>
            <div><dt>Floors</dt><dd>{byFloor.length}</dd></div>
          </dl>
          <div className="hz-spaces">
            {byFloor.map(({ floor, rooms }) => <section key={floor.id}>
              <h3>{floor.name}</h3>
              <ul>{rooms.map(room => <li key={spaceKey(room)}><span>{room.label || 'Unnamed space'}</span>
                <small>{area(room.areaFt2)}</small>
                <button type="button" aria-label={`Remove ${room.label || 'space'} from ${zoneLabel(activeNumber)}`}
                  onClick={() => toggle(room)}>×</button></li>)}</ul>
            </section>)}
            {!assigned.length && <p className="hz-hint">No spaces yet. A zone can include part of a floor or several floors;
              switch floors with the tabs below.</p>}
          </div>
        </> : <p className="hz-hint">No zones yet. Tap <strong>+ New zone</strong> to create Zone 1, then tap the
          conditioned spaces it serves.</p>}
        <p className="hz-unassigned">{spaces.totalAreaFt2 - zonedArea > 0
          ? `${area(spaces.totalAreaFt2 - zonedArea)} of conditioned space not in any zone.` : 'All conditioned space is assigned to zones.'}</p>
        {error && <p className="hz-error" role="alert">{error}</p>}
        <div className="modal-actions">
          <button type="button" className="okay" disabled={saving} onClick={() => { void save() }}>
            {saving ? 'SAVING…' : 'SAVE'}</button>
          <button type="button" className="cancel" disabled={saving} onClick={exit}>CANCEL</button>
        </div>
      </section>
    </div>
  </>, host)
}
