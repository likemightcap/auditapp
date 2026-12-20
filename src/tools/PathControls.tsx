import { useState } from 'react'
import { useEditor } from '../state/EditorContext'
import type { MapEntity } from '../types'
import { worldVertices, pathEntity, usable } from '../utils/paths'

export function PathControls({ e }: { e: MapEntity }) {
  const { dispatch } = useEditor()
  const pts = worldVertices(e)
  const [i, select] = useState(0)
  const [error, warn] = useState(false)
  const p = pts[i] ?? pts[0]
  if (!p) return null
  function shift(axis: 'x' | 'y', delta: number) {
    const next = pts.map((q) => (q === p ? { ...q, [axis]: q[axis] + delta } : q))
    const closed = e.type === 'rectangle'
    const valid = usable(next, closed)
    warn(!valid)
    if (valid) dispatch({ type: 'UPSERT_ENTITY', entity: pathEntity(e, next, closed) })
  }
  const next = pts[(pts.indexOf(p) + 1) % pts.length]
  return (
    <div className="vertex">
      <label>
        Vertex{' '}
        <select value={i} onChange={(ev) => select(+ev.target.value)}>
          {pts.map((q, j) => (
            <option key={j} value={j}>
              {j + 1} · ({q.x}, {q.y})
            </option>
          ))}
        </select>
      </label>
      {(i < pts.length - 1 || e.type === 'rectangle') && (
        <p>Next edge · {+Math.hypot(p.x - next.x, p.y - next.y).toFixed(2)} ft</p>
      )}
      <div className="choices">
        {(['x', 'y'] as const).flatMap((axis) =>
          [-1, 1].map((n) => (
            <button key={axis + n} onClick={() => shift(axis, n)}>
              {axis.toUpperCase()} {n === 1 ? '+1' : '−1'} ft
            </button>
          )),
        )}
      </div>
      {error && <small>That move would cross or collapse an edge.</small>}
    </div>
  )
}
