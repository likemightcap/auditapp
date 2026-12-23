import { inkLabel, planTextInk } from '../shared/planInk'
import { useEffect, useState, type CSSProperties } from 'react'
import { DeleteObject } from './DeleteObject'
import { useMarkerZones } from '../hvac-zones/MarkerZones'
import { zoneLabel, zoneStyle } from '../domain/hvac/zones'
import type { UtilityEntityType } from '../assets/utilityIcons'

const presets = [
  'Fireplace',
  'Mini Split',
  'Generator',
  'Well Pump',
  'Sump Pump',
  'Water Softener',
  'Humidifier',
  'Dehumidifier',
  'HRV / ERV',
  'Oil Tank',
  'Propane Tank',
  'Pool / Spa',
  'Other',
]
const colors = planTextInk
const titles = {
  heater: 'Equipment',
  condenser: 'Condenser',
  gas: 'Gas',
  electric: 'Electric',
  dhw: 'DHW',
  other: 'Other',
}
export interface UtilityLabelSubmit {
  text: string
  color: string
  zoneId?: string
}
export interface UtilityLabelInitialValues extends UtilityLabelSubmit {
  utilityType: UtilityEntityType
}
interface Props {
  isOpen: boolean
  variant?: 'modal' | 'docked'
  onDelete?: () => void
  zoneId?: string
  initialValues: UtilityLabelInitialValues
  onCancel: () => void
  onSubmit: (v: UtilityLabelSubmit) => void
}
export function UtilityLabelModal(props: Props) {
  if (!props.isOpen) return null
  return <LabelEditor {...props} />
}
function LabelEditor({ initialValues, variant, zoneId = '', onDelete, onCancel, onSubmit }: Props) {
  const source = useMarkerZones()
  const { utilityType: type, text } = initialValues
  const isMarker = type === 'heater' || type === 'condenser'
  const zones = source?.job?.hvacZones ?? []
  const [selected, setSelected] = useState(zoneId)
  const [creating, setCreating] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [color, setColor] = useState(initialValues.color.toUpperCase())
  const [label, setLabel] = useState(text)
  const [preset, setPreset] = useState(
    presets.find((p) => p.toUpperCase() === text.toUpperCase()) ?? (text ? 'Other' : ''),
  )
  const docked = variant === 'docked'
  const setPreviewZone = source?.setPreviewZone
  const number = creating ? zones.length + 1 : zones.findIndex((zone) => zone.id === selected) + 1
  useEffect(() => {
    if (!isMarker || !setPreviewZone) return
    setPreviewZone(number)
    return () => setPreviewZone(null)
  }, [isMarker, number, setPreviewZone])
  const save = async (focus = false) => {
    if (saving) return
    setSaving(true)
    try {
      const id = creating && source ? await source.createZone() : selected
      onSubmit({ text: label.trim().toUpperCase(), color, ...(isMarker ? { zoneId: id } : {}) })
      if (focus) source?.requestFocus({ zoneId: id || null })
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not create zone.')
      setSaving(false)
    }
  }
  return (
    <div
      className={'modal-backdrop' + (docked ? ' modal-backdrop-docked' : '')}
      onPointerDown={docked ? undefined : onCancel}
    >
      <section
        className={'text-modal' + (docked ? ' modal-panel-docked' : '')}
        onPointerDown={(e) => e.stopPropagation()}
      >
        {onDelete && !saving && <DeleteObject onDelete={onDelete} />}
        <h2>{titles[type]}</h2>
        {isMarker && (
          <div className="modal-row">
            <label>HVAC zone</label>
            <div className="choices">
              <button
                aria-pressed={!creating && !selected}
                onClick={() => {
                  setCreating(false)
                  setSelected('')
                }}
              >
                Unassigned
              </button>
              {zones.map((zone, i) => (
                <button
                  key={zone.id}
                  className="marker-zone-choice"
                  style={{ '--zone-color': zoneStyle(i + 1).color } as CSSProperties}
                  aria-pressed={!creating && zone.id === selected}
                  onClick={() => {
                    setCreating(false)
                    setSelected(zone.id)
                  }}
                >
                  {zoneLabel(i + 1)}
                </button>
              ))}
              <button
                disabled={!source?.job || saving}
                className={creating ? 'marker-zone-choice' : undefined}
                style={{ '--zone-color': zoneStyle(zones.length + 1).color } as CSSProperties}
                aria-pressed={creating}
                onClick={() => setCreating(true)}
              >
                {creating ? zoneLabel(zones.length + 1) + ' · New' : '+ New zone'}
              </button>
            </div>
            {source?.job && selected && !creating && !zones.some((z) => z.id === selected) && (
              <small>Previous zone unavailable. Choose a zone or Unassigned.</small>
            )}
            <button
              type="button"
              className="tool-action open-zone-focus"
              disabled={!source?.job || saving}
              onClick={() => save(true)}
            >
              {creating ? 'Create & open' : 'Save & open'} {number ? zoneLabel(number) : 'Zones'}
              <svg
                aria-hidden="true"
                width="16"
                height="16"
                viewBox="0 0 16 16"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.7"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M3 8h10m-5-5 5 5-5 5" />
              </svg>
            </button>
          </div>
        )}
        {type === 'other' && (
          <div className="modal-row">
            <label htmlFor="utility-preset">Preset</label>
            <select
              id="utility-preset"
              value={preset}
              onChange={(e) => {
                setPreset(e.target.value)
                setLabel(e.target.value === 'Other' ? '' : e.target.value)
              }}
            >
              <option value="">None</option>
              {presets.map((p) => (
                <option key={p}>{p}</option>
              ))}
            </select>
          </div>
        )}
        {(type !== 'other' || preset === 'Other') && (
          <div className="modal-row">
            <label htmlFor="utility-label">Label</label>
            <input
              id="utility-label"
              className="text-content-input"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder="Optional label"
            />
          </div>
        )}
        <div className="modal-row">
          <label>Label color</label>
          <div className="swatch-row" role="group" aria-label="Utility label color">
            {Object.entries({
              ...colors,
              ...(initialValues.color === 'BLUE' ? { BLUE: '#1117ff' } : {}),
            }).map(([name, fill]) => (
              <button
                key={name}
                type="button"
                title={inkLabel(name)}
                aria-label={inkLabel(name)}
                aria-pressed={name === color}
                style={{ background: fill }}
                onClick={() => setColor(name)}
              />
            ))}
          </div>
        </div>
        {error && <p role="alert">{error}</p>}
        <div className="modal-actions">
          <button type="button" className="okay" disabled={saving} onClick={() => save()}>
            {saving ? 'SAVING…' : 'OKAY'}
          </button>
          <button type="button" className="cancel" disabled={saving} onClick={onCancel}>
            CANCEL
          </button>
        </div>
      </section>
    </div>
  )
}
