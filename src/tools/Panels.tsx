import { inkLabel, planTextInk } from '../shared/planInk'
import { DeleteObject } from '../components/DeleteObject'
import { FeetStepper } from '../components/FeetStepper'
import { useState } from 'react'
import type { ReactNode } from 'react'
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
  door: 'M4 22V2h16v20H4ZM7 22V5h10v17M13 14h2',
  window: 'M2 3h20v18H2ZM5 6h14v12H5Zm7 0v12M5 12h14',
  skylight: 'M2 17l5-14h15l-5 14H2Zm1 3h15l4-11M8 6h10l-3 8H5Z',
  pencil: 'M3 21l5-1L21 7l-4-4L4 16zM14 6l4 4M4 16l4 4',
  line: 'M4 18L10 5l10 11M2 16h4v4H2zM8 3h4v4H8zM18 14h4v4h-4z',
  stairs: 'M4 2h16v20H4zM4 6h16M4 10h16M4 14h16M4 18h16M12 20V4l-3 3m3-3 3 3',
  atticStairs: 'M4 2h16v20H4zM8 5h8v14H8zM8 8h8M8 11h8M8 14h8M8 17h8',
  atticHatch: 'M3 3h18v18H3zM3 3l18 18M3 21L21 3',
  single: 'M3 21V3a18 18 0 0118 18z',
  double: 'M2 18V8a10 10 0 0110 10A10 10 0 0122 8v10Z',
  sliding: 'M2 10h13v2H2zM9 14h13v2H9zM6 6h12l-3-3',
  bilco: 'M3 4h18v16H3zM12 4v16M8 11v3m8-3v3',
  knee: 'M3 21V7a14 14 0 0114 14H3ZM3 11h4M20 3v18',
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
export function ExtraEdit({
  accessId,
  onOk,
  onCancel,
  onDelete,
}: {
  accessId: string | null
  onOk: () => void
  onCancel: () => void
  onDelete: () => void
}) {
  const { state, dispatch } = useEditor()
  const s = state.selection
  const e = state.project.floors
    .find((f) => f.id === state.project.activeFloorId)
    ?.entities.find((e) => s.kind === 'entity' && e.id === s.id)
  if (!e || accessId !== e.id) return null
  const floating = isStair(e.type)
  return (
    <EditFrame floating={floating}>
      <DeleteObject onDelete={onDelete} />
      <h2>{isStair(e.type) ? stairNames[e.type] : e.type === 'pencil' ? 'Pencil' : 'Line'}</h2>
      {floating && <StairSize entity={e} apply={(entity) => dispatch({ type: 'UPSERT_ENTITY', entity })} />}
      {e.type === 'line' && e.metadata.vertices && <PathControls key={e.id} e={e} />}
      {e.type === 'stairs' && (
        <button
          type="button"
          className="object-swap"
          title="Reverse the arrow. Tapping the selected stairs does the same."
          onClick={() => dispatch({ type: 'UPSERT_ENTITY', entity: { ...e, metadata: { ...e.metadata, reverse: !e.metadata.reverse } } })}
        >
          Reverse
        </button>
      )}
      <div className="modal-actions">
        <button className="okay" onClick={onOk}>
          {floating ? 'Done' : 'OKAY'}
        </button>
        <button className="cancel" onClick={onCancel}>
          {floating ? 'Cancel' : 'CANCEL'}
        </button>
      </div>
    </EditFrame>
  )
}
function EditFrame({ floating, children }: { floating: boolean; children: ReactNode }) {
  return (
    <div className={floating ? 'object-frame' : 'modal-backdrop modal-backdrop-docked'}>
      <section className={floating ? 'object-frame' : 'rectangle-modal modal-panel-docked'}>{children}</section>
    </div>
  )
}
function StairSize({ entity: e, apply }: { entity: MapEntity; apply: (e: MapEntity) => void }) {
  return (
    <>
      <FeetStepper floating label="Width" value={e.width} onChange={(width) => apply({ ...e, width })} />
      <FeetStepper floating label="Run" value={e.height} onChange={(height) => apply({ ...e, height })} />
      <button type="button" className="object-swap" onClick={() => apply({ ...e, width: e.height, height: e.width })}>
        Swap
      </button>
    </>
  )
}
export function Options() {
  const {
    state,
    toolSettings: e,
    configureTool: set,
    chain,
    setChain,
    locked,
    setLocked,
    dispatch,
  } = useEditor()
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
        <button
          className="lock-toggle"
          aria-pressed={locked}
          aria-label={locked ? 'Unlock tool' : 'Lock tool'}
          title={locked ? 'Keep placing · tap to unlock' : 'Place once · tap to lock'}
          onClick={() => setLocked(!locked)}
        >
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <rect x="5" y="10" width="14" height="11" rx="2" />
            <path d={locked ? 'M8 10V7a4 4 0 018 0v3' : 'M8 10V7a4 4 0 018 0'} />
            <path d="M12 14v3" />
          </svg>
        </button>
        <button className="tool-done" onClick={() => dispatch({ type: 'SET_TOOL', tool: 'select' })}>
          Done
        </button>
      </div>
      {t === 'line' && (
        <>
          <small>Tap grid points. Return to the first point to close a shape.</small>
          <button
            className="tool-action"
            disabled={!chain.length}
            onClick={() => setChain(chain.slice(0, -1))}
          >
            Undo last point
          </button>
        </>
      )}
      {t === 'pencil' && (
        <>
          <div className="swatch-row">
            {(['#153e34', '#fffefa', '#ad381f', '#214c80'] as const).map((ink, i) => (
              <button
                aria-label={['Pine', 'Black', 'Rust', 'Navy'][i]}
                key={ink}
                // The second ink follows the plan: black on light plans, white on the dark export.
                style={{ background: i === 1 ? planTextInk.WHITE : ink }}
                aria-pressed={ink === m.ink}
                onClick={() => update({ ink })}
              />
            ))}
          </div>
          <div className="choices weights">
            {[0.09, 0.16, 0.28].map((weight, i) => (
              <button
                aria-label={['Fine', 'Medium', 'Bold'][i]}
                key={weight}
                aria-pressed={m.weight === weight}
                onClick={() => update({ weight })}
              >
                <svg width="34" height="28" viewBox="0 0 34 28">
                  <path
                    d="M6 22L28 6"
                    stroke="currentColor"
                    strokeWidth={[1.5, 3.5, 6][i]}
                    strokeLinecap="round"
                  />
                </svg>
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
          <div className="swatch-row">
            {(['WHITE', 'GREEN', 'RED', 'YELLOW'] as const).map((color) => (
              <button
                key={color}
                aria-label={inkLabel(color)}
                style={{
                  background: planTextInk[color],
                }}
                aria-pressed={(m.color ?? 'WHITE') === color}
                onClick={() => update({ color })}
              />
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
