import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { valueOf } from '../domain/audit/fields'
import { useMarkerZones } from './MarkerZones'
import { applyZoneEquipment } from '../domain/hvac/equipment'
import { catalogs } from '../domain/options/catalogs'
import { applyZoneSpaces, layoutSpaces, spaceKey, spaceOutline, zoneAllocation, zoneLabel, zoneOverlayMarkup, zoneOverlays,
  zoneStyle, type ConditionedSpace, type SpaceRef, type ZoneOverlay } from '../domain/hvac/zones'
import { IndexedDbAuditRepository } from '../repositories/IndexedDbAuditRepository'
import { AuditRepositoryError } from '../repositories/AuditRepository'
import { useEditor } from '../state/EditorContext'
import { takeZoneFocus } from './focus'
import { publishZoneLines } from './zoneLines'
import styles from './zone-layer.css?inline'

// Equipment rows are the same HVAC records the HVAC Zones subsection edits, limited to type and location here.
interface DraftEquipment { id: string; type: string | undefined; location: string | undefined; isNew: boolean }
interface DraftZone { id: string; spaces: SpaceRef[]; equipment: DraftEquipment[]; isNew: boolean }
interface Link { floorId:string;objectId:string;zoneId:string;label:string }
interface Draft { links:Link[]; zones: DraftZone[]; activeId: string | null }
type Point = { x: number; y: number }
const points = (outline: Point[]) => outline.map(point => `${point.x},${point.y}`).join(' ')
const area = (value: number) => `${Math.round(value).toLocaleString('en-US')} sq ft`
// Same dimming as the map's selection focus view.
const FOCUS_DIM = 'rgba(11, 22, 40, 0.42)'

function Overlay({ overlays, zoom, prefix, fillOpacity, emphasis, parts, context }: {
  overlays: ZoneOverlay[]; zoom: number; prefix: string; fillOpacity?: number; emphasis?: number; parts?: 'both' | 'badges'
  context?: ZoneOverlay[]
}) {
  const markup = zoneOverlayMarkup(overlays, zoom, { idPrefix: prefix, inset: 3, width: 2, radius: 8, fillOpacity, emphasis, parts,
    minBadgePx: { width: 44, height: 30 }, badgeContext: context })
  return <g pointerEvents="none" dangerouslySetInnerHTML={{ __html: markup }} />
}

export function HvacZoneLayer() {
  const { state, dispatch, integration } = useEditor()
  const jobId = integration?.jobId ?? null
  const [host, setHost] = useState<HTMLElement | null>(null)
  const {job, setJob, focusRequest, requestFocus, previewZone} = useMarkerZones()!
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
  }, [jobId, setJob])
  // Zone mode keeps the layout session busy so Return To Job cannot discard an uncommitted zone edit.
  useEffect(() => integration?.registerActivity('hvac-zones', () => draftRef.current !== null), [integration])
  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => setNotice(null), 3200)
    return () => clearTimeout(timer)
  }, [notice])

  const spaces = useMemo(() => layoutSpaces(project), [project])
  const saved = useMemo(() => job ? zoneAllocation(job, project) : null, [job, project])
  // Saved zone outlines are drawn by the map itself, under windows and doors; only the badges stay here.
  const floorOverlays = useMemo(() => !draft && job && activeFloor ? zoneOverlays(job.hvacZones, project, activeFloor.id) : [],
    [draft, job, project, activeFloor])
  useEffect(() => { publishZoneLines(floorOverlays) }, [floorOverlays])
  useEffect(() => () => publishZoneLines([]), [])

  const enter = useCallback(async (focusId: string | null = null) => {
    const repo = repository.current
    if (!job || (jobId && !repo)) return
    setError(null)
    try {
      const latest = repo && jobId ? await repo.get(jobId) : structuredClone(job)
      if (!latest) throw new Error('This audit job no longer exists.')
      if (integration) setJob(latest)
      const zones: DraftZone[] = latest.hvacZones.map(zone => ({ id: zone.id, spaces: zone.spaces.map(space => ({ ...space })),
        equipment: latest.hvacSystems.filter(system => valueOf(system.hvacZoneId) === zone.id).map(system => ({ id: system.id,
          type: valueOf(system.type), location: valueOf(system.equipmentLocation), isNew: false })),
        isNew: false }))
      const activeId = focusId && zones.some(zone => zone.id === focusId) ? focusId : zones[0]?.id ?? null
      dispatch({ type: 'SET_SELECTION', selection: { kind: 'none' } })
      if (state.activeTool !== 'select') dispatch({ type: 'SET_TOOL', tool: 'select' })
      const links = project.floors.flatMap(floor=>floor.entities.filter(e=>e.type==='heater'||e.type==='condenser').map(e=>({
        floorId:floor.id,objectId:e.id,zoneId:String(e.metadata.hvacZoneId??''),
        label:[e.type==='heater'?'Equipment':'Condenser', e.label, floor.name, `(${e.x}, ${e.y})`].filter(Boolean).join(' · ')
      })))
      const next = { zones, activeId, links }
      draftRef.current = next
      setDraft(next)
    } catch (cause) {
      setNotice(cause instanceof Error ? cause.message : 'HVAC zones could not be opened.')
    }
  }, [dispatch, jobId, state.activeTool, job, project, integration, setJob])

  // Wait for the marker save to render so enter() reads the new link and any new zone.
  useEffect(() => {
    if (!focusRequest || !job) return
    requestFocus(null)
    void enter(focusRequest.zoneId)
  }, [focusRequest, requestFocus, job, enter])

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
    if (!draft || !job || saving || (jobId && !repo)) return
    setSaving(true); setError(null)
    try {
      const latest = repo && jobId ? await repo.get(jobId) : structuredClone(job)
      if (!latest) throw new Error('This audit job no longer exists.')
      if (draft.zones.some(zone => !zone.isNew && !latest.hvacZones.some(item => item.id === zone.id)))
        throw new Error('A zone was removed in the HVAC section. Cancel and reopen zones to continue.')
      const kept = draft.zones.filter(zone => !zone.isNew || zone.spaces.length > 0 || zone.equipment.some(item => item.type) || draft.links.some(link=>link.zoneId===zone.id))
      applyZoneSpaces(latest, kept.map(({ id, spaces: assigned }) => ({ id, spaces: assigned })), project)
      applyZoneEquipment(latest, kept.flatMap(zone => zone.equipment.map(({ id, type, location }) => ({ id, type, location, zoneId: zone.id }))))
      const changed=draft.links.filter(link=> {
        const e=project.floors.find(f=>f.id===link.floorId)?.entities.find(e=>e.id===link.objectId)
        return e && String(e.metadata.hvacZoneId??'')!==link.zoneId
      })
      if(repo && jobId) setJob(await repo.save(latest))
      if(!integration || changed.length) dispatch({type:'SET_ZONE_LINKS',assignments:changed,
        standaloneZones:integration?undefined:JSON.stringify(latest.hvacZones)})
      setNotice('Zones saved.')
      exit()
    } catch (cause) {
      setError(cause instanceof AuditRepositoryError && cause.code === 'conflict'
        ? 'The audit changed elsewhere. Cancel, then reopen zones to load the latest version.'
        : cause instanceof Error ? cause.message : 'Zones could not be saved.')
    } finally { setSaving(false) }
  }

  // A space can belong to several zones, so toggling only changes the active zone.
  const toggle = (space: ConditionedSpace) => setDraft(current => {
    if (!current?.activeId) return current
    const key = spaceKey(space)
    const zones = current.zones.map(zone => {
      if (zone.id !== current.activeId) return zone
      const member = zone.spaces.some(item => spaceKey(item) === key)
      return { ...zone, spaces: member ? zone.spaces.filter(item => spaceKey(item) !== key)
        : [...zone.spaces, { floorId: space.floorId, objectId: space.objectId }] }
    })
    return { ...current, zones }
  })
  const addZone = () => setDraft(current => {
    if (!current || current.zones.some(zone => zone.isNew && !zone.spaces.length && !zone.equipment.length && !current.links.some(l=>l.zoneId===zone.id))) return current
    const created = { id: crypto.randomUUID(), spaces: [], equipment: [], isNew: true }
    return { ...current, zones: [...current.zones, created], activeId: created.id }
  })
  const changeEquipment = (zoneId: string, mutate: (rows: DraftEquipment[]) => DraftEquipment[]) => setDraft(current =>
    current && { ...current, zones: current.zones.map(zone => zone.id === zoneId ? { ...zone, equipment: mutate(zone.equipment) } : zone) })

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

  if (!host) return null
  const style = <style>{styles}</style>
  const transform = `translate(${camera.x}, ${camera.y}) scale(${camera.zoom})`
  const floorSpaces = spaces.floors.find(floor => floor.id === activeFloor?.id)?.spaces ?? []
  const hasFloors = project.floors.length > 0

  const zones = draft?.zones ?? job?.hvacZones ?? []
  const markers = activeFloor?.entities.map(entity => {
    if (entity.type !== 'heater' && entity.type !== 'condenser') return null
    const link = draft?.links.find(item => item.floorId === activeFloor.id && item.objectId === entity.id)
    const id = link?.zoneId ?? entity.metadata.hvacZoneId
    const editing = !draft && state.selection.kind === 'entity' && state.selection.id === entity.id
    const number = editing && previewZone !== null ? previewZone : zones.findIndex(zone => zone.id === id) + 1
    if (!number) return null
    const marker = state.previewEntity?.id === entity.id ? state.previewEntity : entity
    const {color, dashed} = zoneStyle(number)
    const halfW = marker.width * camera.zoom / 2 + 2
    const halfH = marker.height * camera.zoom / 2 + 2
    return <g key={entity.id} className="hz-marker" data-zone={number} pointerEvents="none"
      transform={`translate(${marker.x} ${marker.y}) scale(${1 / camera.zoom})`}>
      <rect x={-halfW} y={-halfH} width={2*halfW} height={2*halfH} rx={5} fill="none"
        stroke="#fff" strokeWidth={4} />
      <rect x={-halfW} y={-halfH} width={2*halfW} height={2*halfH} rx={5} fill="none"
        stroke={color} strokeWidth={2.5} strokeDasharray={dashed ? '5 3' : undefined} />
      <g transform={`translate(${halfW} ${-halfH})`}>
        <circle r={number > 9 ? 10 : 8} fill={color} stroke="#fff" strokeWidth={1.5} />
        <text textAnchor="middle" dominantBaseline="central" className="hz-badge-text">{number}</text>
      </g>
    </g>
  })

  if (!draft) {
    return createPortal(<>
      {style}
      {(floorOverlays.length > 0 || markers?.some(Boolean)) && <svg className="hz-indicators" aria-hidden="true">
        <g transform={transform}><Overlay overlays={floorOverlays} zoom={camera.zoom} prefix="hz-band" parts="badges" />{markers}</g>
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
  const canAdd = !draft.zones.some(zone => zone.isNew && !zone.spaces.length && !zone.equipment.length && !draft.links.some(l=>l.zoneId===zone.id))
  const draftZones = draft.zones.map(zone => ({ id: zone.id, spaces: zone.spaces, heatingLoadPercent: { state: 'unanswered' as const },
    coolingLoadPercent: { state: 'unanswered' as const }, notes: { state: 'unanswered' as const } }))
  const focusOverlays = activeFloor ? zoneOverlays(draftZones, project, activeFloor.id) : []
  const activeOverlays = focusOverlays.filter(overlay => overlay.number === activeNumber)
    .map(overlay => ({ ...overlay, dashed: false }))
  const otherOverlays = focusOverlays.filter(overlay => overlay.number !== activeNumber)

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
          <Overlay overlays={otherOverlays} zoom={camera.zoom} prefix="hz-other" fillOpacity={0.1} context={focusOverlays} />
          <Overlay overlays={activeOverlays} zoom={camera.zoom} prefix="hz-active" fillOpacity={0.22} emphasis={1.6} context={focusOverlays} />
          {markers}
          {floorSpaces.map(space => <polygon key={spaceKey(space)} data-space={spaceKey(space)} className="hz-space"
            points={points(spaceOutline(space.entity))} fill="rgba(255, 255, 255, 0.001)" />)}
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
              <p>{active.isNew ? 'New zone · ' : ''}Tap conditioned spaces on any floor to add or remove them. A space can be in several zones.</p></div>
          </div>
          <dl className="hz-stats">
            <div><dt>Conditioned area</dt><dd>{area(activeArea)}</dd></div>
            <div><dt>Share of home</dt><dd>{spaces.totalAreaFt2 ? `${Math.round(activeArea / spaces.totalAreaFt2 * 100)}%` : '—'}</dd></div>
          </dl>
          {draft.links.length>0 && <div className="hz-equipment">
            <h3>Map equipment</h3>
            {draft.links.map(link=>{
              const assignedTo=number(link.zoneId)
              return <button className="marker-link" type="button" key={JSON.stringify([link.floorId,link.objectId])}
                aria-pressed={link.zoneId===active.id}
                disabled={saving}
                onClick={()=>setDraft({...draft,links:draft.links.map(item=>item===link?{...link,zoneId:item.zoneId===active.id?'':active.id}:item)})}>
                {link.label}<small>{assignedTo ? zoneLabel(assignedTo):'Unassigned'}{assignedTo && assignedTo!==activeNumber ? ' · Move here':''}</small>
              </button>
            })}
          </div>}
          {integration && <div className="hz-equipment">
            <h3>Equipment</h3>
            {active.equipment.map(item => <div className="hz-equipment-row" key={item.id}>
              <label>Type
                <select value={item.type ?? ''} onChange={event => changeEquipment(active.id, rows => rows.map(row =>
                  row.id === item.id ? { ...row, type: event.target.value || undefined } : row))}>
                  <option value="">Choose type…</option>
                  {catalogs.equipmentTypes.map(option => <option key={option.code} value={option.code}>{option.label}</option>)}
                </select></label>
              <label>Location
                <select value={item.location ?? ''} onChange={event => changeEquipment(active.id, rows => rows.map(row =>
                  row.id === item.id ? { ...row, location: event.target.value || undefined } : row))}>
                  <option value="">Choose location…</option>
                  {catalogs.mechanicalLocations.map(option => <option key={option.code} value={option.code}>{option.label}</option>)}
                </select></label>
              {item.isNew && <button type="button" aria-label="Remove equipment"
                onClick={() => changeEquipment(active.id, rows => rows.filter(row => row.id !== item.id))}>×</button>}
            </div>)}
            {!active.equipment.length && <p className="hz-hint">No equipment yet. Add what serves this zone; the rest of the
              details are entered in HVAC Zones.</p>}
            <button type="button" className="hz-add-equipment" onClick={() => changeEquipment(active.id, rows =>
              [...rows, { id: crypto.randomUUID(), type: undefined, location: undefined, isNew: true }])}>+ ADD EQUIPMENT</button>
          </div>}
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
