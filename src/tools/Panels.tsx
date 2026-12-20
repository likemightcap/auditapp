import { useState } from 'react'
import { useEditor } from '../state/EditorContext'
import type { MapEntity } from '../types'
import { RectangleModal } from '../components/RectangleModal'
import { WindowModal } from '../components/WindowModal'
import { DoorModal } from '../components/DoorModal'
import { SlidingGlassDoorModal } from '../components/SlidingGlassDoorModal'
import { changeDoor, doorKinds, roomTool } from './settings'
import { PathControls } from './PathControls'
import { isStair, stairNames } from '../utils/paths'
import { inferFloorPresetFromName } from '../constants/floors'

const paths: Record<string, string> = {
  pencil: 'M3 21l5-1L21 7l-4-4L4 16zM14 6l4 4M4 16l4 4',
  line: 'M4 18L10 5l10 11M2 16h4v4H2zM8 3h4v4H8zM18 14h4v4h-4z',
  stairs: 'M4 2h16v20H4zM4 6h16M4 10h16M4 14h16M4 18h16M12 20V4l-3 3m3-3 3 3',
  atticStairs: 'M5 2h14v20H5zM5 2l14 10L5 22M9 5v14m0-9h6m-6 4h6',
  atticHatch: 'M3 3h18v18H3zM3 3l18 18M3 21L21 3',
  single: 'M3 21V3a18 18 0 0118 18z',
  double: 'M2 18V8a10 10 0 0110 10A10 10 0 0122 8v10Z',
  sliding: 'M2 10h13v2H2zM9 14h13v2H9zM6 6h12l-3-3',
  bilco: 'M3 4h18v16H3zM12 4v16M8 11v3m8-3v3',
  knee: 'M2 18h20M5 18V7h14v11M5 7l14 11M5 18L19 7',
}
export function Glyph({ name }: { name: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width="26"
      height="26"
      stroke="currentColor"
      fill="none"
      strokeWidth="1.6"
      strokeLinejoin="round"
      strokeLinecap="round"
      aria-hidden="true"
    >
      <path d={paths[name]} />
    </svg>
  )
}
export function DoorPicker({ entity, apply }: { entity: MapEntity; apply: (e: MapEntity) => void }) {
  return (
    <div className="choices doors">
      {Object.entries(doorKinds).map(([id, label]) => (
        <button
          key={id}
          type="button"
          aria-pressed={(entity.metadata.doorKind ?? 'single') === id}
          onClick={() => {
            if (entity.metadata.doorKind !== id) apply(changeDoor(entity, id))
          }}
        >
          <Glyph name={id} />
          {label}
        </button>
      ))}
    </div>
  )
}
function Measure({
  label,
  n,
  set,
  min = 1,
}: {
  label: string
  n: number
  set: (n: number) => void
  min?: number
}) {
  return (
    <label className="measure">
      {label}
      <button type="button" onClick={() => set(Math.max(min, n - 1))}>
        −
      </button>
      <input
        type="number"
        inputMode="numeric"
        min={min}
        value={n}
        onFocus={(e) => e.target.select()}
        onChange={(e) => set(Math.max(min, Math.round(Number(e.target.value))))}
      />
      <button type="button" onClick={() => set(n + 1)}>
        +
      </button>
    </label>
  )
}
function Size({ entity: e, apply }: { entity: MapEntity; apply: (e: MapEntity) => void }) {
  return (
    <>
      <Measure label="Width (ft)" n={e.width} set={(width) => apply({ ...e, width })} />
      <Measure label="Run (ft)" n={e.height} set={(height) => apply({ ...e, height })} />
      <button className="tool-action" onClick={() => apply({ ...e, width: e.height, height: e.width })}>
        Swap dimensions
      </button>
    </>
  )
}
export function ExtraEdit() {
  const { state, dispatch } = useEditor()
  const s = state.selection
  const e = state.project.floors
    .find((f) => f.id === state.project.activeFloorId)
    ?.entities.find((e) => s.kind === 'entity' && e.id === s.id)
  if (!e || (!isStair(e.type) && !(e.type === 'line' && e.metadata.vertices))) return null
  return (
    <div className="modal-backdrop modal-backdrop-docked">
      <section className="rectangle-modal modal-panel-docked">
        <h2>{isStair(e.type) ? stairNames[e.type] : 'Line'}</h2>
        {isStair(e.type) ? (
          <Size entity={e} apply={(entity) => dispatch({ type: 'UPSERT_ENTITY', entity })} />
        ) : (
          <PathControls key={e.id} e={e} />
        )}
        <button
          className="tool-action"
          onClick={() => dispatch({ type: 'SET_SELECTION', selection: { kind: 'none' } })}
        >
          Done
        </button>
      </section>
    </div>
  )
}
export function Options() {
  const { state, toolSettings: e, configureTool: set, chain, setChain, dispatch } = useEditor()
  const t = state.activeTool
  const f = state.project.floors.find((f) => f.id === state.project.activeFloorId)
  const preset = f?.floorPreset ?? inferFloorPresetFromName(f?.name ?? '')
  const m = e.metadata
  const update = (values: MapEntity['metadata']) => set({ ...e, metadata: { ...m, ...values } })
  const [initial] = useState(() => ({
    label: e.label,
    widthFt: 12,
    heightFt: 12,
    color: String(m.color),
    unconditioned: !!m.unconditioned,
    ceilingType: m.ceilingType ?? 'standard',
    standardHeightFt: Number(m.standardHeightFt),
    lowHeightFt: Number(m.lowHeightFt),
    highHeightFt: Number(m.highHeightFt),
  }))
  const shared = {
    isOpen: true,
    variant: 'docked' as const,
    onSubmit: () => {},
    onCancel: () => {},
    initialWidthFt: e.width,
    initialHeightFt: e.height,
  }
  const dimensions = (v: { widthFt: number; heightFt: number }) => ({
    ...e,
    width: v.widthFt,
    height: v.heightFt,
  })
  return (
    <div className="tool-options">
      <div className="options-title">
        {isStair(t) ? stairNames[t] : t === 'line' ? 'Line & Shape' : t}
        <button onClick={() => dispatch({ type: 'SET_TOOL', tool: 'select' })}>Done</button>
      </div>
      {t === 'line' && (
        <>
          <small>Tap grid points. Return to the first point to close a shape.</small>
          <button className="tool-action" disabled={!chain} onClick={() => setChain(null)}>
            Finish open line
          </button>
        </>
      )}
      {t === 'pencil' && (
        <>
          <div className="choices">
            {['#153e34', '#fffefa', '#ad381f', '#214c80'].map((ink, i) => (
              <button
                aria-label={['Pine', 'White', 'Rust', 'Navy'][i]}
                key={ink}
                style={{ background: ink }}
                aria-pressed={ink === m.ink}
                onClick={() => update({ ink })}
              />
            ))}
          </div>
          <div className="choices">
            {[0.09, 0.16, 0.28].map((weight, i) => (
              <button key={weight} aria-pressed={m.weight === weight} onClick={() => update({ weight })}>
                {['Fine', 'Medium', 'Bold'][i]}
              </button>
            ))}
          </div>
        </>
      )}
      {t === 'text' && (
        <>
          <label>
            Note
            <input
              placeholder="Enter here or after placement"
              value={e.label}
              onChange={(event) => set({ ...e, label: event.target.value })}
            />
          </label>
          <div className="choices">
            {['WHITE', 'GREEN', 'RED', 'YELLOW'].map((color) => (
              <button
                key={color}
                aria-pressed={(m.color ?? 'WHITE') === color}
                onClick={() => update({ color })}
              >
                {color}
              </button>
            ))}
          </div>
          <div className="choices">
            {['small', 'medium', 'large'].map((textSize) => (
              <button
                key={textSize}
                aria-pressed={(m.textSize ?? 'medium') === textSize}
                onClick={() => update({ textSize })}
              >
                {textSize}
              </button>
            ))}
          </div>
        </>
      )}
      {t === 'bumpout' && (
        <>
          <Measure
            label="Faces"
            min={3}
            n={Number(m.flats || state.project.metadata.bumpOutFlats || 3)}
            set={(n) => update({ flats: Math.min(6, n) })}
          />
          <Measure
            label="Span (ft)"
            min={3}
            n={Number(m.span || state.project.metadata.bumpOutLongEdgeFt || 10)}
            set={(span) => update({ span })}
          />
        </>
      )}
      {roomTool(t) && (
        <RectangleModal
          {...shared}
          placement
          initialValues={initial}
          floorPreset={preset}
          isAtticFloor={preset === 'ATTIC'}
          floorUnconditioned={f?.unconditioned}
          bumpOutHostEdge={t === 'bumpout' ? 'top' : null}
          onLiveChange={({ label, widthFt: _, heightFt: __, ...metadata }) =>
            set({ ...e, label, metadata: { ...m, ...metadata } })
          }
        />
      )}
      {isStair(t) && <Size entity={e} apply={set} />}
      {(t === 'window' || t === 'skylight') && (
        <WindowModal
          {...shared}
          initialGlazing={t === 'window' ? String(m.windowGlazing) : undefined}
          initialFrame={t === 'window' ? String(m.windowFrame) : undefined}
          onLiveChange={(v) =>
            set({
              ...dimensions(v),
              metadata: t === 'window' ? { windowGlazing: v.glazing, windowFrame: v.frame } : {},
            })
          }
        />
      )}
      {t === 'door' && (
        <>
          <DoorPicker entity={e} apply={set} />
          {m.doorKind === 'bilco' && <small>Place on an exterior rectangle edge.</small>}
          {m.doorKind === 'sliding' ? (
            <SlidingGlassDoorModal {...shared} onLiveChange={(v) => set(dimensions(v))} />
          ) : (
            <DoorModal
              key={String(m.doorKind)}
              {...shared}
              initialDoorType={String(m.doorType || '')}
              initialGlassCoverage={String(m.doorGlassCoverage || '')}
              initialMirrored={!!m.mirrored}
              onLiveChange={(v) =>
                set({
                  ...dimensions(v),
                  metadata: {
                    ...m,
                    doorType: v.doorType || undefined,
                    doorGlassCoverage: v.glassCoverage || undefined,
                    mirrored: v.mirrored,
                  },
                })
              }
            />
          )}
        </>
      )}
    </div>
  )
}
