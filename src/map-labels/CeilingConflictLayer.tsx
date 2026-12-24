import { useLayoutEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { useEditor } from '../state/EditorContext'
import { uid } from '../state/editorReducer'
import { ceilingConflicts, resolveConflict } from './ceilingConflicts'
import styles from './ceiling-conflict.css?inline'

const feet = (value: number) => value.toLocaleString('en-US', { maximumFractionDigits: 1 })

// Points out a room drawn through a raised ceiling below it. Nothing changes until the auditor picks an answer.
export function CeilingConflictLayer() {
  const { state, dispatch } = useEditor()
  const [host, setHost] = useState<HTMLElement | null>(null)
  const [failed, setFailed] = useState<string | null>(null)
  useLayoutEffect(() => { setHost(document.querySelector<HTMLElement>('.main-stage .workspace-wrap')) }, [])
  const { project, camera } = state
  const conflicts = useMemo(() => {
    const floor = project.floors.find(item => item.id === project.activeFloorId)
    return floor ? ceilingConflicts(project, floor) : []
  }, [project])
  if (!host || !conflicts.length) return null
  // The question waits while a room is being placed, moved or edited; the shading stays visible throughout.
  const editing = state.selection.kind !== 'none' || state.activeTool !== 'select' || state.previewEntity !== null
  const conflict = conflicts[0]
  const choose = (choice: 'attic' | 'open' | 'keep') => {
    const entities = resolveConflict(conflict, choice, () => uid('ent'))
    if (!entities) { setFailed(conflict.signature); return }
    setFailed(null)
    for (const entity of entities) dispatch({ type: 'UPSERT_ENTITY', entity })
  }
  const path = (shape: typeof conflict.shape) => shape.flat().map(ring => `M${ring.map(([x, y]) => `${x} ${y}`).join('L')}Z`).join('')
  return createPortal(<>
    <style>{styles}</style>
    <svg className="cc-overlay" aria-hidden="true">
      <defs><pattern id="cc-hatch" width="0.8" height="0.8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
        <rect width="0.8" height="0.8" fill="rgba(173, 56, 31, 0.12)" /><path d="M0 0V0.8" stroke="#ad381f" strokeWidth="0.22" /></pattern></defs>
      <g transform={`translate(${camera.x}, ${camera.y}) scale(${camera.zoom})`}>
        {conflicts.map(item => <path key={item.room.id} d={path(item.shape)} fill="url(#cc-hatch)" fillRule="evenodd" stroke="#ad381f" strokeWidth={2 / camera.zoom} />)}
      </g>
    </svg>
    {!editing && <section className="cc-prompt" role="region" aria-label="Raised ceiling below" onPointerDown={event => event.stopPropagation()}>
      <h2>Raised ceiling below</h2>
      <p>{feet(conflict.areaFt2)} ft² of this room sits over a ceiling that rises to {feet(conflict.peakFt)} ft, above the {feet(conflict.storyFt)} ft story.
        {conflicts.length > 1 && ` ${conflicts.length - 1} more on this level.`}</p>
      {failed === conflict.signature && <p role="alert">The shaded part does not follow the grid. Draw the attic area or Open Space over it, or keep the room as drawn.</p>}
      <div>
        <button type="button" className="cc-primary" onClick={() => choose('attic')}>Make it attic</button>
        <button type="button" onClick={() => choose('open')}>Open to below</button>
        <button type="button" onClick={() => choose('keep')}>Keep as drawn</button>
      </div>
    </section>}
  </>, host)
}
