import { stairHost } from './placement'
import { useRef, useState, useEffect } from 'react'
import type { PointerEvent } from 'react'
import { useEditor } from '../state/EditorContext'
import { createEntityFromTool } from '../state/editorReducer'
import type { Point, MapEntity } from '../types'
import { vertices, worldVertices, isStair, same, pathEntity, usable } from '../utils/paths'
import { configure } from './settings'

export function Drawing({ world }: { world: (p: PointEvent) => Point }) {
  const { state, dispatch, toolSettings: d, chain, setChain, completePlacement } = useEditor()
  const tool = state.activeTool
  const [cursor, move] = useState<Point>()
  const entities = state.project.floors.find((f) => f.id === state.project.activeFloorId)?.entities ?? []
  const ghost = cursor && isStair(tool) ? { ...d, ...cursor } : null
  const allowed = ghost && stairHost(ghost, entities)
  const [stroke, draw] = useState<Point[]>([])
  const [error, warn] = useState('')
  const pen = useRef<Point[]>([])
  const active = useRef<number | null>(null)
  const points = chain
  const first = points[0],
    last = points.at(-1)
  const closing = cursor && points.length >= 3 && same(cursor, first)
  const ink = tool === 'pencil'
  const zoom = state.camera.zoom
  const r = Math.max(0.25, 7 / zoom)
  function point(e: PointerEvent) {
    const p = world(e)
    if (ink) return p
    if (points.length >= 3 && Math.hypot(p.x - first.x, p.y - first.y) < Math.max(0.65, 10 / zoom))
      return first
    return { x: Math.round(p.x), y: Math.round(p.y) }
  }
  function track(e: PointerEvent) {
    const p = point(e)
    if (ink) {
      const previous = pen.current.at(-1)
      if (!previous || Math.hypot(p.x - previous.x, p.y - previous.y) * zoom > 1) pen.current.push(p)
      draw([...pen.current])
    } else move(p)
  }
  function commit(e: PointerEvent) {
    const p = point(e)
    const save = (entity: MapEntity) => {
      dispatch({ type: 'UPSERT_ENTITY', entity })
      completePlacement()
    }
    if (isStair(tool)) {
      const marker = configure(createEntityFromTool(tool, p.x, p.y), d)
      if (stairHost(marker, entities)) save(marker)
      else move(p)
      return
    }
    if (ink) {
      const pts = pen.current
      pts.push(p)
      if (pts.length === 2 && same(pts[0], p)) pts[1] = { x: p.x + 0.01, y: p.y }
      save(pathEntity({ ...createEntityFromTool('pencil', 0, 0), metadata: d.metadata }, pts))
      draw([])
      pen.current = []
      return
    }
    if (!first) {
      setChain([p])
      return
    }
    if (same(last!, p)) return
    const close = points.length >= 3 && same(first, p)
    const next = close ? points : [...points, p]
    if (!usable(next, close)) {
      warn('Check for crossed edges')
      return
    }
    if (close) {
      save(configure(pathEntity(createEntityFromTool('rectangle', 0, 0), next, true), d))
      setChain([])
    } else setChain(next)
    move(undefined)
  }
  const preview = last && cursor && !same(last, cursor)
  return (
    <g className="drawing-layer" transform={`translate(${state.camera.x},${state.camera.y}) scale(${zoom})`}>
      <rect
        x={-state.camera.x / zoom}
        y={-state.camera.y / zoom}
        width={100000}
        height={100000}
        fill="transparent"
        onDoubleClick={(e) => e.stopPropagation()}
        onPointerDown={(e) => {
          if (e.button !== 0 || e.altKey) return
          e.stopPropagation()
          e.preventDefault()
          if (active.current !== null) return
          active.current = e.pointerId
          e.currentTarget.setPointerCapture(e.pointerId)
          warn('')
          pen.current = []
          track(e)
        }}
        onPointerMove={(e) => {
          if (active.current === e.pointerId || (!ink && e.pointerType !== 'touch' && !e.buttons)) track(e)
        }}
        onPointerUp={(e) => {
          if (active.current !== e.pointerId) return
          e.stopPropagation()
          active.current = null
          commit(e)
        }}
        onPointerLeave={() => {
          if (active.current === null) move(undefined)
        }}
        onPointerCancel={() => {
          active.current = null
          draw([])
          move(undefined)
        }}
      />
      <g pointerEvents="none">
        {isStair(tool) ? (
          ghost && (
            <g transform={`translate(${ghost.x},${ghost.y})`}>
              <g opacity={allowed ? 0.65 : 0.32}>
                <Mark e={ghost} selected={false} />
              </g>
              <rect
                x={-d.width / 2}
                y={-d.height / 2}
                width={d.width}
                height={d.height}
                fill="none"
                stroke={allowed ? '#075b4e' : '#a22c20'}
                strokeWidth={2 / zoom}
                strokeDasharray={`${6 / zoom} ${3 / zoom}`}
              />
              {!allowed && (
                <g transform={`translate(0,${-d.height / 2}) scale(${1 / zoom})`}>
                  <rect x="-89" y="-32" width="178" height="25" fill="#942e22" rx="5" />
                  <text textAnchor="middle" y="-15" fontSize="12" fill="white">
                    Fit inside one rectangle
                  </text>
                </g>
              )}
            </g>
          )
        ) : ink ? (
          <polyline
            points={stroke.map((p) => p.x + ',' + p.y).join(' ')}
            fill="none"
            stroke={String(d.metadata.ink)}
            strokeWidth={Number(d.metadata.weight)}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        ) : (
          tool === 'line' && (
            <>
              <polyline
                points={points.map((p) => p.x + ',' + p.y).join(' ')}
                fill="none"
                stroke="#0f2a33"
                strokeWidth={2 / zoom}
              />
              {preview && (
                <line
                  x1={last.x}
                  y1={last.y}
                  x2={cursor.x}
                  y2={cursor.y}
                  stroke={closing ? '#1668b5' : '#0f2a33'}
                  strokeWidth={2 / zoom}
                  strokeDasharray={6 / zoom}
                />
              )}
              {points.map((p, i) => (
                <circle
                  key={i}
                  cx={p.x}
                  cy={p.y}
                  r={i === 0 ? r * 1.35 : r * 0.66}
                  stroke="white"
                  strokeWidth={2 / zoom}
                  fill={i ? '#075b4e' : closing ? '#1668b5' : '#ae5833'}
                />
              ))}
              {cursor && (
                <g transform={`translate(${cursor.x},${cursor.y}) scale(${1 / zoom})`}>
                  <circle r="6" fill="white" stroke="#175849" strokeWidth="2" />
                  {preview && (
                    <>
                      <rect
                        x={error ? -93 : -52}
                        y="-42"
                        rx="6"
                        width={error ? 186 : 104}
                        height="26"
                        fill="#174d41"
                      />
                      <text y="-24" fontSize="13" textAnchor="middle" fill="white">
                        {error ||
                          (closing ? 'Close · ' : '') +
                            Number(Math.hypot(cursor.x - last.x, cursor.y - last.y).toFixed(2)) +
                            ' ft'}
                      </text>
                    </>
                  )}
                </g>
              )}
            </>
          )
        )}
      </g>
    </g>
  )
}
type PointEvent = { clientX: number; clientY: number }
export function Mark({ e, selected }: { e: MapEntity; selected: boolean }) {
  const w = e.width,
    m = e.metadata
  const edge = selected ? '#ffdc86' : '#ffffff'
  if (isStair(e.type)) {
    const horizontal = e.type !== 'atticHatch' && e.width > e.height
    const w = horizontal ? e.height : e.width,
      h = horizontal ? e.width : e.height
    const n = e.type === 'stairs' ? Math.min(30, Math.max(3, Math.round(h * 1.3))) : 0
    return (
      <g
        stroke={edge}
        strokeWidth=".12"
        transform={`rotate(${horizontal ? -90 : 0}) translate(${-w / 2},${-h / 2})`}
      >
        <rect width={w} height={h} className={n ? 'plan-stairs' : e.type === 'atticHatch' ? 'plan-hatch-cover' : 'plan-attic-stairs'}
          fill={n ? '#435875' : e.type === 'atticHatch' ? '#965537' : '#73588a'} />
        {Array.from({ length: n - 1 }, (_, i) => (
          <path key={i} d={`M0 ${(h * (i + 1)) / n}h${w}`} />
        ))}
        {e.type === 'atticStairs' && (
          <g fill="none" strokeWidth=".11">
            <rect x={w * 0.21} y={h * 0.11} width={w * 0.58} height={h * 0.78} />
            {Array.from({ length: 5 }, (_, i) => (
              <path key={i} d={`M${w * 0.21} ${h * (0.24 + i * 0.13)}h${w * 0.58}`} />
            ))}
          </g>
        )}
        <path
          transform={n && m.reverse ? `rotate(180 ${w / 2} ${h / 2})` : undefined}
          fill="none"
          d={
            n
              ? `M${w / 2} ${h * 0.88}V${h * 0.1}l-.45 .7m.45-.7l.45 .7`
              : e.type === 'atticHatch'
                ? `M0 0L${w} ${h}M0 ${h}L${w} 0`
                : ''
          }
        />
      </g>
    )
  }
  if (e.type === 'door' && m.doorKind === 'knee')
    return (
      <g transform={`scale(${m.mirrored ? -1 : 1} ${m.flipped ? -1 : 1})`} stroke={edge} strokeWidth=".12">
        <path className="plan-knee-door" fill="#ba6951" d={`M${-w / 2} 0h${w}a${w} ${w} 0 0 1 ${-w} ${w}Z`} />
        <path d={`M${-w / 2} ${w * 0.74}h${w * 0.26}`} />
      </g>
    )
  if (e.type === 'door')
    return (
      <g stroke={edge} strokeWidth=".13" fill="#485966">
        <rect className="plan-bulkhead" x={-w / 2} y={-4} width={w} height={4} />
        <path d="M0 0v-4" />
      </g>
    )
  const pts = vertices(e)
  const path = pts.map((p) => p.x + ',' + p.y).join(' ')
  return (
    <>
      <polyline points={path} fill="none" stroke="transparent" strokeWidth=".8" />
      <polyline
        points={path}
        fill="none"
        strokeLinecap="round"
        strokeLinejoin="round"
        className={m.ink ? undefined : 'plan-line'}
        stroke={selected ? '#ffdc86' : String(m.ink || '#ffffff')}
        strokeWidth={Number(m.weight || 0.19)}
      />
    </>
  )
}

export function VertexHandles({ entity }: { entity: MapEntity }) {
  const { state, dispatch } = useEditor()
  const zoom = state.camera.zoom,
    points = worldVertices(entity)
  const [drag, setDrag] = useState<{ index: number; points: Point[]; valid: boolean } | null>(null)
  const cancel = useRef<AbortController | null>(null)
  useEffect(() => () => cancel.current?.abort(), [])
  function begin(event: PointerEvent<SVGCircleElement>, i: number) {
    event.preventDefault()
    event.stopPropagation()
    if (cancel.current) return
    const controller = new AbortController()
    cancel.current = controller
    const matrix = event.currentTarget.closest<SVGGElement>('.vertex-handles')!.getScreenCTM()!.inverse()
    let previous = points[i]
    function update(e: globalThis.PointerEvent) {
      if (e.pointerId !== event.pointerId) return
      e.stopPropagation()
      const finish = e.type !== 'pointermove'
      const pt = new DOMPoint(e.clientX, e.clientY).matrixTransform(matrix)
      const next = points.map((p, j) => (i === j ? { x: Math.round(pt.x), y: Math.round(pt.y) } : p))
      const valid = usable(next, true)
      setDrag(finish ? null : { index: i, points: next, valid })
      if (e.type !== 'pointercancel' && valid && !same(previous, next[i])) {
        previous = next[i]
        dispatch({ type: 'UPSERT_ENTITY', entity: pathEntity(entity, next, true) })
      }
      if (finish) {
        controller.abort()
        cancel.current = null
      }
    }
    for (const name of ['pointermove', 'pointerup', 'pointercancel'] as const)
      window.addEventListener(name, update, { capture: true, signal: controller.signal })
  }
  return (
    <g className="vertex-handles" transform={`translate(${state.camera.x},${state.camera.y}) scale(${zoom})`}>
      {points.map((p, i) => (
        <g key={i} transform={`translate(${p.x},${p.y}) scale(${1 / zoom})`}>
          <circle r="9" fill="#175849" stroke="#fff" strokeWidth={2.5} pointerEvents="none" />
          <circle r="19" fill="transparent" onPointerDown={(e) => begin(e, i)} />
        </g>
      ))}
      {drag && (
        <g pointerEvents="none">
          {!drag.valid && (
            <polygon
              points={drag.points.map((p) => p.x + ',' + p.y).join(' ')}
              stroke="#a62e1b"
              fill="none"
              strokeWidth={2 / zoom}
            />
          )}
          {[-1, 1].map((offset) => {
            const a = drag.points[drag.index],
              b = drag.points[(drag.index + offset + points.length) % points.length]
            return (
              <g
                key={offset}
                transform={`translate(${(a.x + b.x) / 2},${(a.y + b.y) / 2}) scale(${1 / zoom})`}
              >
                <rect
                  x="-37"
                  y="-12"
                  width="74"
                  height="24"
                  rx="6"
                  fill={drag.valid ? '#175849' : '#a62e1b'}
                />
                <text fill="white" fontSize="12" y="4" textAnchor="middle">
                  {+Math.hypot(a.x - b.x, a.y - b.y).toFixed(2)} ft
                </text>
              </g>
            )
          })}
        </g>
      )}
    </g>
  )
}
