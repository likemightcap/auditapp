import { useRef, useState } from 'react'
import type { PointerEvent } from 'react'
import { useEditor } from '../state/EditorContext'
import { createEntityFromTool } from '../state/editorReducer'
import type { Point, MapEntity } from '../types'
import { vertices, worldVertices, isStair, same, pathEntity, usable } from '../utils/paths'
import { configure } from './settings'

export function Drawing({ world }: { world: (p: PointEvent) => Point }) {
  const { state, dispatch, toolSettings: d, chain, setChain } = useEditor()
  const tool = state.activeTool
  const [cursor, move] = useState<Point>()
  const [stroke, draw] = useState<Point[]>([])
  const [error, warn] = useState('')
  const pen = useRef<Point[]>([])
  const active = useRef<number | null>(null)
  const floor = state.project.floors.find((f) => f.id === state.project.activeFloorId)!
  const existing = floor.entities.find((e) => e.id === chain?.id && e.type === 'line')
  const points = existing ? worldVertices(existing) : chain ? [chain.start] : []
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
    const save = (entity: MapEntity) => dispatch({ type: 'UPSERT_ENTITY', entity })
    if (isStair(tool)) {
      save(configure(createEntityFromTool(tool, p.x, p.y), d))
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
      setChain({ start: p })
      return
    }
    if (same(last!, p)) return
    const close = points.length >= 3 && same(first, p)
    const next = close ? points : [...points, p]
    if (!usable(next, close)) {
      warn('Check for crossed edges')
      return
    }
    const base = existing ?? createEntityFromTool('line', 0, 0)
    const entity = pathEntity(base, next, close)
    save(close ? configure(entity, d) : entity)
    setChain(close ? null : { id: entity.id, start: first })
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
          if (active.current === e.pointerId || (!ink && e.pointerType === 'mouse' && !e.buttons)) track(e)
        }}
        onPointerUp={(e) => {
          if (active.current !== e.pointerId) return
          e.stopPropagation()
          active.current = null
          commit(e)
        }}
        onPointerCancel={() => {
          active.current = null
          draw([])
          move(undefined)
        }}
      />
      <g pointerEvents="none">
        {ink ? (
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
              {preview && (
                <line
                  x1={last.x}
                  y1={last.y}
                  x2={cursor.x}
                  y2={cursor.y}
                  stroke={closing ? '#ffda77' : 'white'}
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
                  fill={i ? '#175849' : closing ? '#ffda77' : '#ae5833'}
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
  const edge = selected ? '#ffd37d' : '#fffefa'
  if (isStair(e.type)) {
    const horizontal = e.type === 'stairs' && e.width > e.height
    const w = horizontal ? e.height : e.width,
      h = horizontal ? e.width : e.height
    const n = e.type === 'stairs' ? Math.min(30, Math.max(3, Math.round(h * 1.3))) : 0
    return (
      <g
        stroke={edge}
        strokeWidth=".12"
        transform={`rotate(${horizontal ? -90 : 0}) translate(${-w / 2},${-h / 2})`}
      >
        <rect width={w} height={h} fill={n ? '#45685e' : e.type === 'atticHatch' ? '#965537' : '#73588a'} />
        {Array.from({ length: n - 1 }, (_, i) => (
          <path key={i} d={`M0 ${(h * (i + 1)) / n}h${w}`} />
        ))}
        <path
          fill="none"
          d={
            n
              ? `M${w / 2} ${h * 0.88}V${h * 0.1}l-.45 .7m.45-.7l.45 .7`
              : e.type === 'atticHatch'
                ? `M0 0L${w} ${h}M0 ${h}L${w} 0`
                : `M0 0L${w} ${h / 2}L0 ${h}`
          }
        />
      </g>
    )
  }
  if (e.type === 'door')
    return (
      <g stroke={edge} strokeWidth=".13" fill={m.doorKind === 'bilco' ? '#485966' : '#a45b36'}>
        <rect
          x={-w / 2}
          y={m.doorKind === 'bilco' ? -4 : 0}
          width={w}
          height={m.doorKind === 'bilco' ? 4 : 1}
        />
        <path d={m.doorKind === 'bilco' ? 'M0 0v-4' : `M${-w / 2} 0l${w} 1m0-1l-${w} 1`} />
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
        stroke={selected ? '#ffdc86' : String(m.ink || '#ffffff')}
        strokeWidth={Number(m.weight || 0.19)}
      />
    </>
  )
}
