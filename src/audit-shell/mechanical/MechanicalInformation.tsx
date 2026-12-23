import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { answered, valueOf, type Field, type Measurement } from '../../domain/audit/fields'
import { hvacSchema, improvementSchema, type DistributionSystem, type HvacSystem, type HvacZone, type WaterHeater } from '../../domain/audit/model'
import { deleteHvacSystem, setEquipmentType } from '../../domain/hvac/equipment'
import { assignSystemZone, createZone, equipmentLoad, modeSystems, removeZone, zoneAllocation, zoneLabel, zoneSystems } from '../../domain/hvac/zones'
import { requestZoneFocus } from '../../hvac-zones/focus'
import { catalogs, ductLeakageAssumptions } from '../../domain/options/catalogs'
import { AuditRepositoryError } from '../../repositories/AuditRepository'
import { SubsectionNavigation } from '../SubsectionNavigation'
import { ModalHeading, PanelHeading, RecordRequirement } from '../DesignSystem'
import { distributionTitle, equipmentTitle, percentText, waterSummary, waterTitle } from './mechanicalPresentation'
import { ZonesWorkspace, type ZoneActions } from './ZonesWorkspace'
import { Icon } from '../Icon'
import { IllustratedChoice, ObservationMenu } from '../fields/IllustratedChoice'
import { equipmentIllustration, waterHeaterIllustration } from '../illustrations'
import { useSubsectionPreference } from '../useSubsectionPreference'
import { useEditingDialog } from '../useEditingDialog'
import { formatMeasurement } from '../fields/measurementFormatting'
import { YearInput } from '../fields/YearInput'
import { chooseObservation } from '../fields/fieldInput'
import { OptionalField, InsulationLayers } from '../envelope/FloorFoundationFields'
import type { AtticSession, AtticSnapshot } from '../envelope/AtticSession'
import { coolingTypes, equipmentIdentity, exact, fuelsForHeating, fuelsForWater, hasSeparateComponents, hasTank, heatingTypes, isCombustion,
  isHeatPump, newDistribution, newHvac, newWaterHeater, setDistributionEquipment, tonsToBtu,
  validateMechanical } from './mechanicalModel'
import '../job-info/job-information.css'
import '../envelope/envelope-information.css'
import '../envelope/floor-foundation.css'
import { NameplateScanner } from './nameplate/NameplateScanner'
import { applyNameplate, type NameplateRecord } from './nameplate/applyNameplate'
import './mechanical.css'

const sections = [
  { id: 'zones', navLabel: 'Zones', icon: 'zones' },
  { id: 'water', navLabel: 'Water Heating', icon: 'drop' },
] as const
type Section = typeof sections[number]['id']
const recordPath = (kind: 'hvac' | 'distribution' | 'water', id: string) =>
  `/${kind === 'hvac' ? 'hvacSystems' : kind === 'distribution' ? 'distributionSystems' : 'waterHeaters'}/${encodeURIComponent(id)}`
type Editor = { kind: 'hvac'; mode: 'heating' | 'cooling'; record: HvacSystem; isNew: boolean } |
  { kind: 'distribution'; record: DistributionSystem; isNew: boolean; link?: readonly string[] } |
  { kind: 'water'; record: WaterHeater; isNew: boolean }
type Editable = HvacSystem | DistributionSystem | WaterHeater
const unitCodes: Record<string, string> = {
  '%': 'percent', 'Btu/h': 'btu_per_hour', 'Btu/Wh': 'btu_per_wh',
  'gallons': 'us_gallons', 'R': 'r_value', 'CFM': 'cfm', 'Pa': 'pa', 'sq ft': 'sq_ft',
  'EF': 'ratio', 'UEF': 'ratio', 'COP': 'ratio',
  SEER: 'btu_per_wh', SEER2: 'btu_per_wh', EER: 'btu_per_wh',
  EER2: 'btu_per_wh', CEER: 'btu_per_wh',
}
const choice = <T extends string>(label: string, value: Field<T>, onChange: (field: Field<T>) => void,
  options: readonly { code: T; label: string }[]) =>
  <OptionalField label={label} value={value} onChange={onChange} options={options} observations />
function useClearHiddenError(onInvalid: (invalid: boolean) => void) {
  const report = useRef(onInvalid)
  useEffect(() => { report.current = onInvalid }, [onInvalid])
  useEffect(() => () => report.current(false), [])
}
function Numeric({ label, value, unit, presets, scalar, suggested, onChange, onInvalid }: {
  label: string; value: Field<number> | Field<Measurement>; unit?: string
  presets?: readonly number[]; scalar?: boolean
  // An automatic estimate shown as the selection (and prefilled under Other / Exact) until the auditor enters a value.
  suggested?: number
  onChange: (field: Field<number> | Field<Measurement>) => void
  onInvalid: (invalid: boolean) => void
}) {
  useClearHiddenError(onInvalid)
  const [raw, setRaw] = useState<string | null>(null)
  const [custom, setCustom] = useState(false)
  const [invalid, setInvalid] = useState(false)
  const measured = value.state === 'answered' ? value.value : undefined
  const entered = typeof measured === 'number' ? measured :
    measured && measured.kind !== 'range' ? measured.value : undefined
  const current = entered ?? (value.state === 'unanswered' ? suggested : undefined)
  const shown = raw !== null && (invalid || raw === '' && current === undefined ||
    Number(raw) === current) ? raw : current === undefined ? '' : String(current)
  const enter = (text: string) => {
    setRaw(text)
    if (!text.trim()) { setInvalid(false); onInvalid(false); onChange({ state: 'unanswered' }); return }
    const number = Number(text)
    const bad = !Number.isFinite(number) || number < 0 || unit === '%' && number > 100 ||
      !unit && label.includes('Year') &&
      (!Number.isInteger(number) || number > new Date().getFullYear())
    setInvalid(bad)
    onInvalid(bad)
    if (!bad) onChange(unit && !scalar ? exact(number, unitCodes[unit] ?? unit) : answered(number))
  }
  const preset = presets?.some(item => item === current)
  const otherActive = custom || current !== undefined && !preset
  return <div className="audit-attic-association">
    <label>{label}{unit && !label.toLowerCase().includes(unit.toLowerCase()) && ` (${unit})`}
      {(!presets || custom || current !== undefined && !preset) && <span className={unit ? 'audit-control-with-unit' : undefined}>
        <input type="text" inputMode="decimal" value={shown} aria-invalid={invalid}
          onChange={event => enter(event.target.value)} />
        {unit && <span aria-hidden="true">{unit}</span>}
      </span>}
    </label>
    {presets && <div className="audit-ff-choice" role="group" aria-label={`${label} presets`}>
      {presets.map(number => <button key={number} type="button" aria-pressed={!custom && current === number}
        onClick={() => { setCustom(false); enter(String(number)) }}>{formatMeasurement(number, unit === 'Btu/h' ? 'capacity' : 'decimal')}</button>)}
      <button type="button" aria-pressed={otherActive} onClick={() => setCustom(true)}>Other / Exact</button>
    </div>}
    {value.state !== 'unanswered' && <button type="button" className="audit-ff-observe"
      onClick={() => { setRaw(null); setInvalid(false); onInvalid(false); onChange({ state: 'unanswered' }) }}>Clear</button>}
    <button type="button" className="audit-ff-observe" onClick={() => {
      setRaw(null); setInvalid(false); onInvalid(false); onChange({ state: 'not_observed', reason: '' })
    }}>Not observed</button>
    {value.state === 'not_observed' && <small>Not observed</small>}
    {invalid && <small role="alert">Enter a valid {unit === '%' ? 'percentage from 0 to 100' : 'nonnegative number'}.</small>}
  </div>
}
const heatCapacity = [40000, 50000, 60000, 70000, 80000, 90000, 100000, 120000, 140000, 150000]
const tons = [0.5, 0.75, 1, 1.5, 2, 2.5, 3, 3.5, 4, 5]
const gallons = [20, 30, 40, 50, 60, 65, 75, 80, 100]
function InstallationYear({ value, change, invalid }: {
  value: Field<number>; change: (value: Field<number>) => void; invalid: (bad: boolean) => void
}) {
  useClearHiddenError(invalid)
  const id = useId()
  const [custom, setCustom] = useState(false)
  const [raw, setRaw] = useState<string | null>(null)
  const text = raw ?? String(valueOf(value) ?? '')
  const bad = raw !== null && raw.trim() !== '' && (!/^\d+$/.test(raw) || Number(raw) > new Date().getFullYear())
  const enter = (next: string) => {
    setRaw(next)
    const valid = /^\d+$/.test(next) && Number(next) <= new Date().getFullYear()
    invalid(next.trim() !== '' && !valid)
    if (valid) change(answered(Number(next)))
    else if (!next.trim()) change({ state: 'unanswered' })
  }
  const cell = { state: value.state, input: text, reason: 'reason' in value ? value.reason : '' }
  return <div className="audit-attic-association">
    <label htmlFor={id}>Installation Year</label>
    <YearInput cell={cell} customMode={custom} onCustomMode={next => {
      setCustom(next); setRaw(null); invalid(false)
    }} inputProps={{ id, value: text, 'aria-invalid': bad, onChange: e => enter(e.target.value) }}
      onChange={enter} onObservation={state => {
        const observation = chooseObservation(cell, state)
        if (observation.state !== 'answered') change(observation.state === 'unanswered'
          ? { state: 'unanswered' } : { state: observation.state, reason: observation.reason })
        setRaw(null); invalid(false)
      }} />
    {bad && <small role="alert">Enter a whole year no later than {new Date().getFullYear()}.</small>}
  </div>
}
// Every type stays one tap away; once chosen, the picture collapses so the form starts near the top.
function TypePicture<T extends string>({ label, value, options, image, onChange }: {
  label: string; value: Field<T>; options: readonly { code: T; label: string }[]
  image: (code: string | undefined) => string | null; onChange: (field: Field<T>) => void
}) {
  const selected = options.find(item => item.code === valueOf(value))
  const [open, setOpen] = useState(!selected)
  return <div className="audit-mechanical-wide audit-type-picture">
    <div className="audit-field-heading"><span className="audit-info-label">{label}</span>
      <ObservationMenu label={label} state={value.state} onChange={state => { onChange(state === 'unanswered' ? { state } : { state, reason: '' }); setOpen(true) }} /></div>
    {open || !selected ? <IllustratedChoice label={label} size="equipment" value={selected?.code} onChange={code => { onChange(answered(code)); setOpen(false) }}
      options={options.map(item => ({ ...item, image: image(item.code) }))} /> :
      <div className="audit-type-selected">{image(selected.code) && <img src={image(selected.code)!} alt="" />}<strong>{selected.label}</strong>
        <button type="button" className="audit-button audit-button-secondary" onClick={() => setOpen(true)}>Change type</button></div>}
    {value.state !== 'answered' && value.state !== 'unanswered' && <p className="audit-observation-note">Recorded as {value.state.replaceAll('_', ' ')}.</p>}
  </div>
}
function HvacFields({ record, mode, snapshot, update, number, invalid }: {
  record: HvacSystem; mode: 'heating' | 'cooling'; snapshot: AtticSnapshot
  update: (mutate: (item: HvacSystem) => void) => void
  number: (label: string, value: Field<number> | Field<Measurement>,
    change: (field: Field<number> | Field<Measurement>) => void, unit?: string,
    presets?: readonly number[], scalar?: boolean, validationKey?: string) => React.ReactNode
  invalid: (key: string, bad: boolean) => void
}) {
  const type = valueOf(record.type)
  const combustion = isCombustion(record)
  const separate = hasSeparateComponents(record)
  const hasHeating = valueOf(record.category) !== 'cooling_only'
  const hasCooling = valueOf(record.category) !== 'heating_only'
  const pump = isHeatPump(record)
  const dualCapable = !type || pump || separate || type === 'other'
  const job = snapshot.draft
  const zoneId = valueOf(record.hvacZoneId)
  const draftJob = job ? { ...job, hvacSystems: [...job.hvacSystems.filter(item => item.id !== record.id), record] } : null
  const allocation = draftJob ? zoneAllocation(draftJob, snapshot.layout?.project) : null
  const zone = allocation?.zones.find(item => item.zone.id === zoneId)
  const identityField = (target: 'heating' | 'cooling', key: 'manufacturer' | 'model' | 'serialNumber') =>
    <OptionalField key={`${target}-${key}`} label={key === 'model' ? 'Model number' : key === 'serialNumber' ? 'Serial number' : 'Manufacturer'}
      value={equipmentIdentity(record, target)[key]} onChange={field => update(item => { equipmentIdentity(item, target)[key] = field })} />
  const installation = (target: 'heating' | 'cooling', keyPrefix: string) =>
    <InstallationYear key={`${keyPrefix}-year`} value={equipmentIdentity(record, target).modelYear}
      invalid={bad => invalid(`${keyPrefix} year`, bad)}
      change={field => update(item => { equipmentIdentity(item, target).modelYear = field })} />
  const age = (target: 'heating' | 'cooling', keyPrefix: string) =>
    number('Approximate age', equipmentIdentity(record, target).approximateAgeYears,
      field => update(item => { equipmentIdentity(item, target).approximateAgeYears = field as Field<number> }),
      'years', undefined, true, `${keyPrefix} age`)
  // Non-component equipment has one physical identity, shown once in the first applicable group.
  const identityTarget = hasHeating ? 'heating' : 'cooling'
  const identityLabels = { modelYear: 'Installation year', approximateAgeYears: 'Approximate age', model: 'Model number',
    manufacturer: 'Manufacturer', serialNumber: 'Serial number' } as const
  const legacyIdentity = separate ? (Object.keys(identityLabels) as (keyof typeof identityLabels)[])
    .map(key => ({ key, field: record.identity[key] }))
    .flatMap(({ key, field }) => field.state === 'answered' &&
      !(['heating', 'cooling'] as const).some(part => valueOf<string | number>(record[part].identity[key]) === field.value)
      ? [`${identityLabels[key]}: ${field.value}`] : []) : []
  const ducted = type === undefined || [
    'furnace', 'furnace_ac', 'furnace_heat_pump', 'electric_furnace', 'packaged_furnace_ac',
    'central_ac', 'central_heat_pump', 'geothermal', 'packaged_heat_pump', 'packaged_ac',
  ].includes(type)
  const [coolingUnit, setCoolingUnit] = useState<'tons' | 'btu_per_hour'>(
    valueOf(record.cooling.capacity)?.unit === 'btu_per_hour' ? 'btu_per_hour' : 'tons')
  const group = (id: string, title: string) =>
    <h3 className="audit-mechanical-group" data-equipment-group={id}><Icon name="hvac-dhw" />{title}</h3>
  const load = (part: 'heating' | 'cooling') => {
    if (!zone || !draftJob || !allocation) return number(`${part === 'heating' ? 'Heating' : 'Cooling'} load served`,
      part === 'heating' ? record.heatingLoadPercent : record.coolingLoadPercent,
      field => update(item => { item[part === 'heating' ? 'heatingLoadPercent' : 'coolingLoadPercent'] = field as Field<number> }),
      '%', [25, 50, 75, 100], true)
    const zoneLoad = zone[part]
    const peers = modeSystems(draftJob, zone.zone.id, part)
    const served = equipmentLoad(draftJob, allocation, record, part)
    const shareKey = part === 'heating' ? 'zoneHeatingSharePercent' : 'zoneCoolingSharePercent'
    return <div key={part} className="audit-mechanical-wide audit-mechanical-load">
      <p>{zoneLabel(zone.number)} {part} load: <strong>{zoneLoad.effective === null ? 'not yet allocated'
        : `${percentText(zoneLoad.effective)}${zoneLoad.manual === null ? ' (Home Layout estimate)' : ''}`}</strong></p>
      {peers.length > 1 && number(`Share of ${zoneLabel(zone.number)} ${part} load`, record[shareKey],
        field => update(item => { item[shareKey] = field as Field<number> }), '%', [25, 50, 75, 100], true, `${part} zone share`)}
      <small>{served.percent === null ? `Enter this system's share of the zone's ${part} load to calculate its home load.`
        : `This equipment serves ${percentText(served.percent)} of the home's ${part} load.`}</small>
    </div>
  }
  return <>
    {job && <div className="audit-mechanical-wide audit-zone-picker" role="group" aria-label="Serves zone">
      <span>Serves</span>
      {allocation?.zones.map(item => <button key={item.zone.id} type="button" aria-pressed={zoneId === item.zone.id}
        style={{ '--zone-color': item.color } as React.CSSProperties}
        onClick={() => update(system => {
          system.hvacZoneId = answered(item.zone.id)
          system.zoneHeatingSharePercent = { state: 'unanswered' }
          system.zoneCoolingSharePercent = { state: 'unanswered' }
        })}><span className="audit-zone-dot" aria-hidden="true" />{zoneLabel(item.number)}</button>)}
      <button type="button" aria-pressed={!zoneId} onClick={() => update(system => {
        system.hvacZoneId = { state: 'unanswered' }
        system.zoneHeatingSharePercent = { state: 'unanswered' }
        system.zoneCoolingSharePercent = { state: 'unanswered' }
      })}>Not assigned</button>
    </div>}
    {group('identification', 'Equipment identification & configuration')}
    <TypePicture label="Equipment type" value={record.type} image={equipmentIllustration} onChange={field => update(item => {
      const nextType = valueOf(field)
      if (nextType) setEquipmentType(item, nextType)
      else item.type = field
    })} options={catalogs.equipmentTypes.filter(item => item.code === type || (mode === 'heating' ? heatingTypes : coolingTypes).some(option => option.code === item.code))} />
    {dualCapable && choice('Functions', record.category, field => update(item => { item.category = field }),
      catalogs.equipmentCategories)}
    {!dualCapable && <p className="audit-attic-association">Functions<br /><strong>{hasHeating ? 'Heating Only' : 'Cooling Only'}</strong></p>}
    {choice('Equipment location', record.equipmentLocation, field => update(item => { item.equipmentLocation = field }),
      catalogs.mechanicalLocations)}
    {ducted && choice('Airflow direction', record.flow, field => update(item => { item.flow = field }), catalogs.flowDirections)}
    {hasHeating && <>
      {group('heating-fuel-age', 'Fuel & equipment age')}
      {choice('Fuel type', record.heating.fuel, field => update(item => { item.heating.fuel = field }), fuelsForHeating(type))}
      {identityField('heating', 'manufacturer')}
      {installation('heating', separate ? 'heating' : 'shared')}
      {age('heating', separate ? 'heating' : 'shared')}
      {group('heating-capacity', 'Equipment characteristics & capacity')}
      {combustion && <div className="audit-attic-association">Condensing equipment
        <div className="audit-ff-choice" role="group" aria-label="Condensing equipment">
          {([['Condensing', true], ['Non-condensing', false]] as const).map(([label, value]) =>
            <button type="button" key={label} aria-pressed={valueOf(record.heating.condensing) === value}
              onClick={() => update(item => { item.heating.condensing = answered(value) })}>{label}</button>)}
          <button type="button" aria-pressed={record.heating.condensing.state === 'not_observed'}
            onClick={() => update(item => { item.heating.condensing = { state: 'not_observed', reason: '' } })}>
            Not observed</button>
        </div>
      </div>}
      {combustion && number('Input capacity', record.heating.inputCapacity,
        field => update(item => { item.heating.inputCapacity = field as Field<Measurement & { unit: 'btu_per_hour' | 'tons' }> }),
        'Btu/h', heatCapacity, false, 'Heating input capacity')}
      {number('Output capacity', record.heating.outputCapacity,
        field => update(item => { item.heating.outputCapacity = field as Field<Measurement & { unit: 'btu_per_hour' | 'tons' }> }),
        'Btu/h', heatCapacity, false, 'Heating output capacity')}
    </>}
    {hasCooling && <>
      {(separate || !hasHeating) && <>
        {group('cooling-age', separate ? 'Cooling component age' : 'Equipment age')}
        {age('cooling', separate ? 'cooling' : 'shared')}
        {identityField(separate ? 'cooling' : identityTarget, 'manufacturer')}
        {installation(separate ? 'cooling' : identityTarget, separate ? 'cooling' : 'shared')}
      </>}
      {group('cooling-capacity', 'Cooling capacity')}
      <div className="audit-mechanical-wide audit-ff-choice" role="group" aria-label="Cooling capacity unit">
        {(['tons', 'btu_per_hour'] as const).map(unit => <button key={unit} type="button"
          aria-pressed={coolingUnit === unit} onClick={() => {
            if (unit === coolingUnit) return
            update(item => {
              const capacity = valueOf(item.cooling.capacity)
              if (capacity && capacity.kind !== 'range')
                item.cooling.capacity = exact(unit === 'btu_per_hour' ? tonsToBtu(capacity.value) :
                  capacity.value / 12000, unit) as typeof item.cooling.capacity
            })
            setCoolingUnit(unit)
          }}>{unit === 'tons' ? 'Tons' : 'Btu/h'}</button>)}
      </div>
      {number('Cooling capacity', record.cooling.capacity,
        field => update(item => { item.cooling.capacity = field as Field<Measurement & { unit: 'btu_per_hour' | 'tons' }> }),
        coolingUnit, coolingUnit === 'tons' ? tons : undefined)}
      <small className="audit-attic-modal-note">1 ton = {formatMeasurement(tonsToBtu(1), 'capacity')} Btu/h.
        Switching units converts the entered number; keep the observed nameplate unit when known.</small>
    </>}
    {group('load', zone ? `Load served in ${zoneLabel(zone.number)}` : 'Load served')}
    {hasHeating && load('heating')}
    {hasCooling && load('cooling')}
    {group('additional', 'Additional equipment information')}
    {identityField(identityTarget, 'model')}
    {identityField(identityTarget, 'serialNumber')}
    {separate && hasHeating && hasCooling && <>
      {identityField('cooling', 'model')}
      {identityField('cooling', 'serialNumber')}
    </>}
    {legacyIdentity.length > 0 && <p className="audit-mechanical-wide audit-attic-modal-note">
      Saved system identity (component not assigned): {legacyIdentity.join(' · ')}</p>}
    {choice('Condition', record.condition, field => update(item => { item.condition = field }), catalogs.equipmentConditions)}
    {hasHeating && combustion && choice('Venting', record.heating.venting,
      field => update(item => { item.heating.venting = field }), catalogs.ventingTypes)}
    {hasHeating && combustion && number('AFUE', record.heating.afue,
      field => update(item => { item.heating.afue = field as Field<Measurement & { unit: 'percent' }> }),
      '%', [80, 90, 92, 95, 96, 98])}
    {hasHeating && (pump || type === 'furnace_heat_pump') && <>
      {number('HSPF', record.heating.hspf,
        field => update(item => { item.heating.hspf = field as Field<Measurement & { unit: 'btu_per_wh' }> }), 'Btu/Wh')}
      {number('HSPF2', record.heating.hspf2,
        field => update(item => { item.heating.hspf2 = field as Field<Measurement & { unit: 'btu_per_wh' }> }), 'Btu/Wh')}
      {number('COP', record.heating.cop,
        field => update(item => { item.heating.cop = field as Field<Measurement & { unit: 'ratio' }> }), 'COP')}
    </>}
    {hasCooling && (['seer', 'seer2', 'eer', 'eer2', 'ceer'] as const)
      .filter(key => key === 'ceer'
        ? ['room_ac', 'through_wall_ac', 'portable_ac'].includes(type ?? '')
        : key === 'seer' || key === 'seer2'
          ? !['room_ac', 'through_wall_ac', 'portable_ac', 'evaporative'].includes(type ?? '')
          : type !== 'evaporative')
      .map(key =>
      <div key={key}>{number(key.toUpperCase(), record.cooling[key],
        field => update(item => { item.cooling[key] = field as Field<Measurement & { unit: 'btu_per_wh' }> }),
        key.toUpperCase())}</div>)}
    {ducted && number('Filter width', record.filterWidth,
      field => update(item => { item.filterWidth = field as Field<Measurement & { unit: 'ft' | 'in' }> }), 'in')}
    {(!zone || record.zoneArea.state !== 'unanswered') && number(zone ? 'Saved equipment zone area' : 'Zone area', record.zoneArea,
      field => update(item => { item.zoneArea = field as Field<Measurement & { unit: 'sq_ft' }> }), 'sq ft')}
    {(['height', 'width', 'depth'] as const).map(key =>
      <div key={key}>{number(`Equipment ${key}`, record.dimensions[key],
        field => update(item => { item.dimensions[key] = field as Field<Measurement & { unit: 'ft' | 'in' }> }), 'in')}</div>)}
    <fieldset className="audit-attic-mapped audit-mechanical-wide"><legend>Distribution systems</legend>
      {snapshot.draft?.distributionSystems.map(item => <label key={item.id} className="audit-attic-object">
        <input type="checkbox" checked={record.distributionIds.includes(item.id)}
          onChange={event => {
            const checked = event.currentTarget.checked
            update(system => { system.distributionIds = checked
              ? [...new Set([...system.distributionIds, item.id])] : system.distributionIds.filter(id => id !== item.id) })
          }} />
        {distributionTitle(item)}{(() => {
          const users = snapshot.draft?.hvacSystems.filter(other => other.id !== record.id && other.distributionIds.includes(item.id)) ?? []
          return users.length ? ` — shared with ${users.map(equipmentTitle).join(', ')}` : ''
        })()}
      </label>)}
      {!snapshot.draft?.distributionSystems.length && <small>Add distribution from this equipment's zone card after saving.</small>}
    </fieldset>
    <OptionalField label="Equipment notes" value={record.notes}
      onChange={field => update(item => { item.notes = field })} multiline />
  </>
}
function DistributionFields({ record, snapshot, update, number, invalid, associated, onAssociate }: {
  record: DistributionSystem; snapshot: AtticSnapshot
  update: (mutate: (item: DistributionSystem) => void) => void
  number: (label: string, value: Field<number> | Field<Measurement>,
    change: (field: Field<number> | Field<Measurement>) => void, unit?: string,
    presets?: readonly number[], scalar?: boolean) => React.ReactNode
  invalid: (key: string, bad: boolean) => void
  associated: readonly string[]
  onAssociate: (id: string, checked: boolean) => void
}) {
  const ducted = valueOf(record.type) === 'ducted' || record.type.state === 'unanswered'
  return <>
    {choice('Distribution type', record.type, field => update(item => { item.type = field }), catalogs.distributionTypes)}
    <fieldset className="audit-attic-mapped audit-mechanical-wide"><legend>Associated equipment</legend>
      {snapshot.draft?.hvacSystems.map(system => <label key={system.id} className="audit-attic-object">
        <input type="checkbox" checked={associated.includes(system.id)}
          onChange={event => onAssociate(system.id, event.currentTarget.checked)} />
        {equipmentTitle(system)}{(() => {
          const zone = valueOf(system.hvacZoneId)
          const index = zone ? snapshot.draft?.hvacZones.findIndex(item => item.id === zone) ?? -1 : -1
          return index >= 0 ? ` — ${zoneLabel(index + 1)}` : ''
        })()}
      </label>)}
      {!snapshot.draft?.hvacSystems.length && <small>Add heating or cooling equipment to a zone first.</small>}
    </fieldset>
    {ducted && <>
      {choice('Duct construction', record.material, field => update(item => { item.material = field }), catalogs.ductMaterials)}
      {(['supplyLocations', 'returnLocations'] as const).map(key =>
        <fieldset key={key} className="audit-attic-mapped audit-mechanical-wide">
          <legend>{key === 'supplyLocations' ? 'Supply' : 'Return'} duct locations</legend>
          {record[key].map(location => <div key={location.id} className="audit-mechanical-location">
            {choice('Location', location.location, field => update(item => {
              item[key].find(entry => entry.id === location.id)!.location = field
            }), catalogs.locations)}
            {choice('Conditioning', location.conditioning, field => update(item => {
              item[key].find(entry => entry.id === location.id)!.conditioning = field
            }), catalogs.conditioning)}
            {number('Approximate share', location.percent, field => update(item => {
              item[key].find(entry => entry.id === location.id)!.percent = field as Field<number>
            }), '%', [25, 50, 75, 100], true)}
            <button type="button" className="audit-attic-delete" onClick={() => update(item => {
              item[key] = item[key].filter(entry => entry.id !== location.id)
            })}>Remove location</button>
          </div>)}
          <button type="button" className="audit-attic-add" onClick={() => update(item => {
            item[key].push({ id: crypto.randomUUID(), location: { state: 'unanswered' },
              conditioning: { state: 'unanswered' }, percent: { state: 'unanswered' } })
          })}>Add {key === 'supplyLocations' ? 'supply' : 'return'} location</button>
        </fieldset>)}
      {choice('Duct insulation', record.insulationType,
        field => update(item => { item.insulationType = field }), catalogs.ductInsulationTypes)}
      {number('Insulation R-value', record.insulationRValue,
        field => update(item => { item.insulationRValue = field as Field<Measurement & { unit: 'r_value' }> }), 'R')}
      <div className="audit-mechanical-wide">
        <InsulationLayers layers={record.insulation} onInvalid={invalid}
          onChange={layers => update(item => { item.insulation = layers })} />
      </div>
      {number('Supply duct width', record.supplyWidth,
        field => update(item => { item.supplyWidth = field as Field<Measurement & { unit: 'ft' | 'in' }> }), 'in')}
      {number('Supply duct height', record.supplyHeight,
        field => update(item => { item.supplyHeight = field as Field<Measurement & { unit: 'ft' | 'in' }> }), 'in')}
      {choice('Leakage assessment', record.leakage.method,
        field => update(item => { item.leakage.method = field }), catalogs.leakageMethods)}
      {valueOf(record.leakage.method) === 'assumed' && choice('Estimated leakage class',
        record.leakage.assumption, field => update(item => { item.leakage.assumption = field }),
        ductLeakageAssumptions)}
      {valueOf(record.leakage.method) === 'measured' && <>
        {choice('Measured leakage context', record.leakage.context,
          field => update(item => { item.leakage.context = field }), catalogs.leakageContexts)}
        {number('Measured duct leakage', record.leakage.flow,
          field => update(item => { item.leakage.flow = field as Field<Measurement & { unit: 'cfm' }> }), 'CFM')}
        {number('Test pressure', record.leakage.pressure,
          field => update(item => { item.leakage.pressure = field as Field<Measurement & { unit: 'pa' }> }), 'Pa')}
      </>}
      {valueOf(record.insulationType) === 'none' && <p className="audit-attic-modal-note">
        Photograph uninsulated attic ducts when observed. Evidence can be attached in a future phase.</p>}
    </>}
    <OptionalField label="Distribution notes" value={record.notes}
      onChange={field => update(item => { item.notes = field })} multiline />
  </>
}
function WaterFields({ record, snapshot, update, number, invalid }: {
  record: WaterHeater; snapshot: AtticSnapshot
  update: (mutate: (item: WaterHeater) => void) => void
  number: (label: string, value: Field<number> | Field<Measurement>,
    change: (field: Field<number> | Field<Measurement>) => void, unit?: string,
    presets?: readonly number[], scalar?: boolean) => React.ReactNode
  invalid: (key: string, bad: boolean) => void
}) {
  const type = valueOf(record.type)
  const fuel = valueOf(record.fuel)
  return <>
    <TypePicture label="Water heater type" value={record.type} image={waterHeaterIllustration} onChange={field => update(item => {
      item.type = field
      if (valueOf(item.fuel) && !fuelsForWater(valueOf(field)).some(option => option.code === valueOf(item.fuel)))
        item.fuel = { state: 'unanswered' }
    })} options={catalogs.waterHeaterTypes} />
    {choice('Fuel', record.fuel, field => update(item => { item.fuel = field }), fuelsForWater(type))}
    {choice('Equipment location', record.equipmentLocation,
      field => update(item => { item.equipmentLocation = field }), catalogs.mechanicalLocations)}
    {choice('Condition', record.condition, field => update(item => { item.condition = field }), catalogs.equipmentConditions)}
    {(['manufacturer', 'model', 'serialNumber'] as const).map(key =>
      <OptionalField key={key} label={key === 'model' ? 'Model number' : key === 'serialNumber' ? 'Serial number' : 'Manufacturer'}
        value={record.identity[key]} onChange={field => update(item => { item.identity[key] = field })} />)}
    {number('Installation Year', record.identity.modelYear,
      field => update(item => { item.identity.modelYear = field as Field<number> }))}
    {number('Approximate age', record.identity.approximateAgeYears,
      field => update(item => { item.identity.approximateAgeYears = field as Field<number> }), 'years', undefined, true)}
    {hasTank(record) && number('Tank capacity', record.tankCapacity,
      field => update(item => { item.tankCapacity = field as Field<Measurement & { unit: 'us_gallons' }> }), 'gallons', gallons)}
    {type !== 'indirect' && number('Input capacity', record.inputCapacity,
      field => update(item => { item.inputCapacity = field as Field<Measurement & { unit: 'btu_per_hour' | 'tons' }> }),
      'Btu/h', heatCapacity)}
    {number('Energy Factor (EF)', record.ef,
      field => update(item => { item.ef = field as Field<Measurement & { unit: 'ratio' }> }), 'EF')}
    {number('Uniform Energy Factor (UEF)', record.uef,
      field => update(item => { item.uef = field as Field<Measurement & { unit: 'ratio' }> }), 'UEF')}
    {fuel !== 'electricity' && fuel !== undefined && number('Thermal efficiency', record.thermalEfficiency,
      field => update(item => { item.thermalEfficiency = field as Field<Measurement & { unit: 'percent' }> }), '%')}
    {fuel !== 'electricity' && fuel !== undefined && choice('Venting', record.venting,
      field => update(item => { item.venting = field }), catalogs.ventingTypes)}
    {(type === 'indirect' || type === 'boiler_coil') && <label className="audit-attic-association">
      Associated boiler
      <select value={valueOf(record.boilerId) ?? ''} onChange={event => update(item => {
        item.boilerId = event.target.value ? answered(event.target.value) : { state: 'unanswered' }
      })}>
        <option value="">Not linked</option>
        {snapshot.draft?.hvacSystems.filter(item => valueOf(item.type) === 'boiler')
          .map(item => <option key={item.id} value={item.id}>{equipmentTitle(item)}</option>)}
      </select>
    </label>}
    {hasTank(record) && <div className="audit-mechanical-wide">
      <h3>Tank insulation</h3><InsulationLayers layers={record.tankInsulation} onInvalid={invalid}
        onChange={layers => update(item => { item.tankInsulation = layers })} singleConfiguration />
    </div>}
    <div className="audit-mechanical-wide"><h3>Pipe insulation</h3>
      <InsulationLayers layers={record.pipeInsulation} onInvalid={invalid}
        onChange={layers => update(item => { item.pipeInsulation = layers })} singleConfiguration /></div>
    {(type === 'heat_pump' || type === 'tank') && <>
      {(['height', 'width', 'depth'] as const).map(key =>
        <div key={key}>{number(`Equipment ${key}`, record.dimensions[key],
          field => update(item => { item.dimensions[key] = field as Field<Measurement & { unit: 'ft' | 'in' }> }), 'in')}</div>)}
      {number('Height clearance', record.heightClearance,
        field => update(item => { item.heightClearance = field as Field<Measurement & { unit: 'ft' | 'in' }> }), 'in')}
    </>}
    <OptionalField label="Water heater notes" value={record.notes}
      onChange={field => update(item => { item.notes = field })} multiline />
  </>
}
function MechanicalModal({ editor, session, snapshot, close }: {
  editor: Editor; session: AtticSession; snapshot: AtticSnapshot; close: () => void
}) {
  const [record, setRecord] = useState<Editable>(() => structuredClone(editor.record))
  const [associated, setAssociated] = useState<string[]>(() => editor.kind === 'distribution'
    ? editor.link ? [...editor.link]
      : snapshot.draft?.hvacSystems.filter(system => system.distributionIds.includes(editor.record.id)).map(system => system.id) ?? [] : [])
  const [replacement, setReplacement] = useState(() => editor.kind !== 'distribution'
    ? structuredClone(snapshot.draft?.improvements.find(item => valueOf(item.targetEntityId) === editor.record.id)
      ?? null) : null)
  const [invalid, setInvalid] = useState<Record<string, boolean>>({})
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [confirm, setConfirm] = useState(false)
  const [scanning, setScanning] = useState(false)
  // Counts applied scans. Changing it rebuilds the inputs so they show the confirmed values and units.
  const [scans, setScans] = useState({ count: 0, values: 0 })
  const lock = useRef(false)
  const dialog = useEditingDialog()
  const modify = <T extends Editable>(mutate: (item: T) => void) => setRecord(previous => {
    const next = structuredClone(previous) as T
    mutate(next)
    return next
  })
  const invalidField = (key: string, bad: boolean) => setInvalid(previous =>
    Boolean(previous[key]) === bad ? previous : { ...previous, [key]: bad })
  const number = (label: string, value: Field<number> | Field<Measurement>,
    change: (field: Field<number> | Field<Measurement>) => void, unit?: string, presets?: readonly number[],
    scalar?: boolean, validationKey = label) =>
    <Numeric key={validationKey} label={label} value={value} unit={unit} presets={presets} scalar={scalar} onChange={change}
      onInvalid={bad => invalidField(validationKey, bad)} />
  const changeReplacement = (mutate: (item: NonNullable<typeof replacement>) => void) => {
    setReplacement(previous => {
      const next = structuredClone(previous ?? improvementSchema.create())
      next.targetEntityId = answered(record.id)
      mutate(next)
      return next
    })
  }
  const persist = async (remove = false) => {
    if (lock.current) return
    if (Object.values(invalid).some(Boolean)) { setError('Correct invalid measurements before saving.'); return }
    lock.current = true; setSaving(true); setError(null)
    try {
      await session.saveModal(job => {
        const list = editor.kind === 'hvac' ? job.hvacSystems :
          editor.kind === 'distribution' ? job.distributionSystems : job.waterHeaters
        const index = list.findIndex(item => item.id === record.id)
        if (editor.isNew ? index >= 0 : index < 0)
          throw new Error('This equipment changed elsewhere. Review the latest audit before saving.')
        if (remove) {
          if (editor.kind === 'distribution' && job.hvacSystems.some(item => item.distributionIds.includes(record.id)))
            throw new Error('Unlink associated HVAC equipment before deleting this distribution system.')
          if (editor.kind === 'distribution' && job.testing.ductTests.some(item => valueOf(item.distributionId) === record.id))
            throw new Error('Unlink associated duct tests before deleting this distribution system.')
          if (editor.kind === 'water' && job.improvements.some(item => valueOf(item.targetEntityId) === record.id))
            throw new Error('Remove the linked replacement plan before deleting this water heater.')
          if (index < 0) throw new Error('Unsaved equipment cannot be deleted.')
          if (editor.kind === 'hvac') deleteHvacSystem(job, record.id)
          else {
            if (editor.kind === 'water' && (job.testing.caz.some(item => item.equipmentIds.includes(record.id)) ||
              job.testing.combustionTests.some(item => valueOf(item.equipmentId) === record.id) ||
              job.testing.safety.some(item => item.details && valueOf(item.details.relatedRecord) === record.id) ||
              job.thermostats.some(item => item.hvacSystemIds.includes(record.id))))
              throw new Error('Unlink associated diagnostic observations or thermostats before deleting this equipment.')
            list.splice(index, 1)
          }
        } else {
          if (editor.kind === 'hvac') {
            const zone = valueOf((record as HvacSystem).hvacZoneId)
            if (zone && !job.hvacZones.some(item => item.id === zone))
              throw new Error('The selected zone changed elsewhere. Review the latest audit before saving.')
            if (index < 0) job.hvacSystems.push(record as HvacSystem)
            else job.hvacSystems[index] = record as HvacSystem
          } else if (editor.kind === 'distribution') {
            const duct = structuredClone(record as DistributionSystem)
            if (valueOf(duct.insulationType) === 'none' &&
                [...duct.supplyLocations, ...duct.returnLocations]
                  .some(location => valueOf(location.location) === 'attic') &&
                !duct.evidence.some(item => valueOf(item.requirement) === 'Uninsulated attic ducts')) {
              duct.evidence.push({ id: crypto.randomUUID(), requirement: answered('Uninsulated attic ducts'),
                attachmentReference: { state: 'unanswered' }, notes: { state: 'unanswered' } })
            }
            if (index < 0) job.distributionSystems.push(duct)
            else job.distributionSystems[index] = duct
            setDistributionEquipment(job, duct.id, associated)
          } else {
            if (index < 0) job.waterHeaters.push(record as WaterHeater)
            else job.waterHeaters[index] = record as WaterHeater
          }
          if (editor.kind !== 'distribution') {
            const existing = job.improvements.findIndex(item => valueOf(item.targetEntityId) === record.id)
            if (!replacement && existing >= 0) job.improvements.splice(existing, 1)
            if (replacement && existing >= 0) job.improvements[existing] = replacement
            else if (replacement) job.improvements.push(replacement)
          }
          validateMechanical(job)
        }
      })
      close()
    } catch (cause) {
      setError(cause instanceof AuditRepositoryError && cause.code === 'conflict'
        ? 'The audit changed in another tab. Your entries remain here; reload the latest audit before retrying.'
        : cause instanceof Error ? cause.message : 'Save failed. Your entries remain here.')
    } finally { lock.current = false; setSaving(false) }
  }
  const zoneId = editor.kind === 'hvac' ? valueOf((record as HvacSystem).hvacZoneId) : undefined
  const zoneIndex = zoneId ? snapshot.draft?.hvacZones.findIndex(item => item.id === zoneId) ?? -1 : -1
  const title = editor.kind === 'hvac' ? equipmentTitle(record as HvacSystem) :
    editor.kind === 'water' ? 'Water heater' : 'Distribution system'
  const proposed = replacement?.proposedEquipment
  return <dialog ref={dialog} className="audit-attic-modal audit-mechanical-modal audit-design-modal" aria-labelledby="audit-mechanical-modal-title"
    onCancel={event => { if (saving) event.preventDefault(); else close() }}>
    <header className="audit-attic-modal-header"><ModalHeading id="audit-mechanical-modal-title" title={title}
      icon={editor.kind === 'water' ? 'water-heater' : editor.kind === 'distribution' ? 'layout' : 'hvac-dhw'}
      subtitle={editor.kind === 'hvac' ? `${zoneIndex >= 0 ? `${zoneLabel(zoneIndex + 1)} · ` : ''}Heating and cooling equipment`
        : editor.kind === 'distribution' ? 'Air or hydronic distribution' : 'Domestic hot water'} />
      <RecordRequirement path={recordPath(editor.kind, record.id)} />
      <button type="button" className="audit-attic-modal-close" aria-label="Close without saving"
        disabled={saving} onClick={close}><Icon name="close" /></button></header>
    <div className="audit-attic-modal-body">
      {editor.kind !== 'distribution' && <div className="audit-mechanical-wide audit-nameplate-entry">
        <button type="button" className="audit-button audit-button-secondary" onClick={() => setScanning(true)}><Icon name="scan" />Scan nameplate</button>
        <span role="status">{scans.values ? `${scans.values} nameplate ${scans.values === 1 ? 'value' : 'values'} added. Save to keep ${scans.values === 1 ? 'it' : 'them'}.`
          : 'Fill in the maker, model, serial and ratings from a photo of the label.'}</span>
      </div>}
      {editor.kind === 'hvac' ? <HvacFields key={scans.count} record={record as HvacSystem} mode={editor.mode} snapshot={snapshot}
        update={mutate => modify<HvacSystem>(mutate)} number={number} invalid={invalidField} /> :
        editor.kind === 'distribution' ? <DistributionFields record={record as DistributionSystem}
          snapshot={snapshot} update={mutate => modify<DistributionSystem>(mutate)}
          number={number} invalid={invalidField} associated={associated} onAssociate={(id, checked) =>
            setAssociated(previous => checked ? [...new Set([...previous, id])] : previous.filter(other => other !== id))} /> :
          <WaterFields key={scans.count} record={record as WaterHeater} snapshot={snapshot}
            update={mutate => modify<WaterHeater>(mutate)} number={number} invalid={invalidField} />}
      {editor.kind === 'water' && <details className="audit-mechanical-wide">
        <summary>Replacement planning (separate from existing equipment)</summary>
        <div className="audit-attic-modal-grid">
          {choice('Replacement consideration', replacement?.waterHeaterReplacement ?? { state: 'unanswered' },
            field => changeReplacement(item => { item.waterHeaterReplacement = field }), catalogs.replacements)}
          {number('Heat pump installation space length', replacement?.heatPumpSpaceLength ?? { state: 'unanswered' },
            field => changeReplacement(item => { item.heatPumpSpaceLength = field as Field<Measurement & { unit: 'ft' | 'in' }> }), 'in')}
          {number('Heat pump installation space width', replacement?.heatPumpSpaceWidth ?? { state: 'unanswered' },
            field => changeReplacement(item => { item.heatPumpSpaceWidth = field as Field<Measurement & { unit: 'ft' | 'in' }> }), 'in')}
        </div>
        {replacement && <button type="button" className="audit-attic-link"
          onClick={() => setReplacement(null)}>Remove replacement plan</button>}
        <p className="audit-attic-modal-note">Space dimensions do not establish installation feasibility.</p>
      </details>}
      {editor.kind === 'hvac' && <details className="audit-mechanical-wide">
        <summary>Proposed replacement (separate from existing equipment)</summary>
        {proposed ? <div className="audit-attic-modal-grid">
          <OptionalField label="Proposed equipment type" value={proposed.typeDescription}
            onChange={field => changeReplacement(item => {
              if (!item.proposedEquipment) throw new Error('Proposed equipment was removed.')
              item.proposedEquipment.typeDescription = field
            })} />
          {(['manufacturer', 'model', 'serialNumber'] as const).map(key =>
            <OptionalField key={key} label={`Proposed ${key === 'serialNumber' ? 'serial number' : key}`}
              value={proposed.identity[key]} onChange={field => changeReplacement(item => {
                if (!item.proposedEquipment) throw new Error('Proposed equipment was removed.')
                item.proposedEquipment.identity[key] = field
              })} />)}
          <button type="button" className="audit-attic-link"
            onClick={() => changeReplacement(item => { item.proposedEquipment = null })}>Remove proposed equipment</button>
        </div> : <button type="button" className="audit-attic-add" onClick={() => changeReplacement(item => {
          const sample = hvacSchema.create()
          item.proposedEquipment = { typeDescription: { state: 'unanswered' },
            identity: sample.identity, dimensions: sample.dimensions }
        })}>Add proposed equipment</button>}
        {replacement && <button type="button" className="audit-attic-link"
          onClick={() => setReplacement(null)}>Remove replacement plan</button>}
        <p className="audit-attic-modal-note">No equipment or savings are recommended automatically.</p>
      </details>}
      {error && <p role="alert">{error}</p>}
      {scanning && editor.kind !== 'distribution' && <NameplateScanner onClose={() => setScanning(false)}
        separate={editor.kind === 'hvac' && hasSeparateComponents(record as HvacSystem)}
        item={editor.kind === 'hvac' ? { kind: 'hvac', record: record as HvacSystem, target: editor.mode } : { kind: 'water', record: record as WaterHeater }}
        onApply={(target, values) => {
          modify<HvacSystem | WaterHeater>(item => applyNameplate(editor.kind === 'hvac'
            ? { kind: 'hvac', record: item as HvacSystem, target } : { kind: 'water', record: item as WaterHeater } satisfies NameplateRecord, values))
          setScans(previous => ({ count: previous.count + 1, values: values.size }))
          setScanning(false)
        }} />}
    </div>
    <footer className="audit-attic-modal-footer">
      {!editor.isNew && (confirm ? <>
        <span>Delete this record?</span>
        <button type="button" className="audit-attic-delete" disabled={saving}
          onClick={() => { void persist(true) }}>Confirm delete</button>
        <button type="button" className="audit-attic-link" onClick={() => setConfirm(false)}>Keep</button>
      </> : <button type="button" className="audit-attic-delete" disabled={saving}
        onClick={() => setConfirm(true)}>Delete</button>)}
      <button type="button" className="audit-button audit-button-secondary" disabled={saving} onClick={close}>Cancel</button>
      <button type="button" className="audit-button" disabled={saving} onClick={() => { void persist() }}>
        <Icon name="check" />{saving ? 'Saving...' : editor.kind === 'distribution' ? 'Save distribution'
          : editor.kind === 'water' ? 'Save water heater' : 'Save equipment'}</button>
    </footer>
  </dialog>
}
function ZoneModal({ zoneId, session, snapshot, close }: {
  zoneId: string; session: AtticSession; snapshot: AtticSnapshot; close: () => void
}) {
  const job = snapshot.draft
  const [record, setRecord] = useState<HvacZone | null>(() => structuredClone(job?.hvacZones.find(item => item.id === zoneId) ?? null))
  const [invalid, setInvalid] = useState<Record<string, boolean>>({})
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [confirm, setConfirm] = useState(false)
  const dialog = useEditingDialog()
  const allocation = useMemo(() => job && record ? zoneAllocation({ ...job,
    hvacZones: job.hvacZones.map(item => item.id === record.id ? record : item) }, snapshot.layout?.project) : null,
  [job, record, snapshot.layout])
  const summary = allocation?.zones.find(item => item.zone.id === zoneId)
  if (!job || !record || !summary) return null
  const label = zoneLabel(summary.number)
  const equipment = zoneSystems(job, zoneId)
  const later = job.hvacZones.length - summary.number
  const persist = async (remove = false) => {
    if (saving) return
    if (Object.values(invalid).some(Boolean)) { setError('Correct invalid percentages before saving.'); return }
    setSaving(true); setError(null)
    try {
      await session.saveModal(draft => {
        const index = draft.hvacZones.findIndex(item => item.id === zoneId)
        if (index < 0) throw new Error('This zone changed elsewhere. Review the latest audit before saving.')
        if (remove) removeZone(draft, zoneId)
        else draft.hvacZones[index] = { ...draft.hvacZones[index], heatingLoadPercent: record.heatingLoadPercent,
          coolingLoadPercent: record.coolingLoadPercent, notes: record.notes }
        validateMechanical(draft)
      })
      close()
    } catch (cause) {
      setError(cause instanceof AuditRepositoryError && cause.code === 'conflict'
        ? 'The audit changed in another tab. Your entries remain here; reload the latest audit before retrying.'
        : cause instanceof Error ? cause.message : 'Save failed. Your entries remain here.')
    } finally { setSaving(false) }
  }
  const loadField = (part: 'heating' | 'cooling') => {
    const key = part === 'heating' ? 'heatingLoadPercent' : 'coolingLoadPercent'
    const load = summary[part]
    return <div className="audit-mechanical-wide audit-mechanical-load">
      <Numeric label={`${part === 'heating' ? 'Heating' : 'Cooling'} load served`} value={record[key]} unit="%" scalar
        presets={[25, 50, 75, 100]} suggested={load.estimate ?? undefined}
        onChange={field => setRecord(previous => previous && { ...previous, [key]: field as Field<number> })}
        onInvalid={bad => setInvalid(previous => ({ ...previous, [part]: bad }))} />
      <small>{load.estimate !== null ? `Home Layout estimate: ${percentText(load.estimate)} (by conditioned area).`
        : load.service === 'not_served' ? `No ${part} equipment is assigned to this zone.`
          : 'No Home Layout estimate yet; assign spaces in Home Layout or enter the percentage.'}
        {record[key].state !== 'unanswered' && load.estimate !== null && <> <button type="button" className="audit-attic-link"
          onClick={() => setRecord(previous => previous && { ...previous, [key]: { state: 'unanswered' } })}>Use estimate</button></>}</small>
    </div>
  }
  return <dialog ref={dialog} className="audit-attic-modal audit-mechanical-modal audit-design-modal" aria-labelledby="audit-zone-modal-title"
    onCancel={event => { if (saving) event.preventDefault(); else close() }}>
    <header className="audit-attic-modal-header"><ModalHeading id="audit-zone-modal-title" title={label} icon="hvac-dhw"
      subtitle={`${summary.spaces.length ? `${summary.areaFt2.toLocaleString('en-US')} sq ft from Home Layout` : 'No mapped spaces'} · Zone load allocation`} />
      <button type="button" className="audit-attic-modal-close" aria-label="Close without saving"
        disabled={saving} onClick={close}><Icon name="close" /></button></header>
    <div className="audit-attic-modal-body">
      <p className="audit-mechanical-wide audit-attic-modal-note">Estimates divide the home's mapped conditioned area by zone;
        space shared by overlapping zones is split between them, and heating and cooling are estimated separately.
        They are not calculated heating or cooling loads; enter percentages when the real distribution differs.</p>
      {loadField('heating')}
      {loadField('cooling')}
      <OptionalField label="Zone notes" value={record.notes}
        onChange={field => setRecord(previous => previous && { ...previous, notes: field })} multiline />
      {error && <p role="alert">{error}</p>}
    </div>
    <footer className="audit-attic-modal-footer">
      {confirm ? <>
        <span>Remove {label}?{equipment.length ? ` ${equipment.length} equipment ${equipment.length === 1 ? 'record moves' : 'records move'} to Not assigned.` : ''}
          {later > 0 ? ` Later zones renumber with their spaces and equipment.` : ''}</span>
        <button type="button" className="audit-attic-delete" disabled={saving} onClick={() => { void persist(true) }}>Confirm remove</button>
        <button type="button" className="audit-attic-link" onClick={() => setConfirm(false)}>Keep</button>
      </> : <button type="button" className="audit-attic-delete" disabled={saving} onClick={() => setConfirm(true)}>Remove zone</button>}
      <button type="button" className="audit-button audit-button-secondary" disabled={saving} onClick={close}>Cancel</button>
      <button type="button" className="audit-button" disabled={saving} onClick={() => { void persist() }}>
        <Icon name="check" />{saving ? 'Saving...' : 'Save zone'}</button>
    </footer>
  </dialog>
}
export function MechanicalInformation({ session, snapshot, onOpenLayout }: {
  session: AtticSession; snapshot: AtticSnapshot; onOpenLayout?: () => void
}) {
  const preference = useSubsectionPreference<Section>(session.id, 'hvac-dhw', sections, 'zones')
  const section = preference.selected
  const selected = sections.find(item => item.id === section)!
  const [editor, setEditor] = useState<Editor | null>(null)
  const [zoneEditor, setZoneEditor] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const body = useRef<HTMLDivElement>(null)
  const job = snapshot.draft
  const project = snapshot.layout?.project
  const allocation = useMemo(() => job ? zoneAllocation(job, project) : null, [job, project])
  const run = async (mutate: (draft: NonNullable<typeof job>) => void) => {
    if (busy) return
    setBusy(true); setNotice(null)
    try {
      await session.saveModal(draft => { mutate(draft); validateMechanical(draft) })
    } catch (cause) {
      setNotice(cause instanceof AuditRepositoryError && cause.code === 'conflict'
        ? 'The audit changed in another tab. Reload the latest audit before retrying.'
        : cause instanceof Error ? cause.message : 'Save failed.')
    } finally { setBusy(false) }
  }
  const actions: ZoneActions = {
    addZone: () => { void run(draft => { createZone(draft) }) },
    editZone: zone => setZoneEditor(zone.id),
    mapZone: zoneId => {
      try { requestZoneFocus(session.id, zoneId) } catch { /* Opening Home Layout still works without a focus hint. */ }
      onOpenLayout?.()
    },
    quickEdit: (systemId, mutate) => { void run(draft => {
      const system = draft.hvacSystems.find(item => item.id === systemId)
      if (!system) throw new Error('This equipment changed elsewhere. Review the latest audit before saving.')
      mutate(system)
    }) },
    addSystem: (zoneId, mode, type) => {
      const record = newHvac(mode)
      if (type) setEquipmentType(record, type)
      if (zoneId) record.hvacZoneId = answered(zoneId)
      setEditor({ kind: 'hvac', mode, record, isNew: true })
    },
    editSystem: system => setEditor({ kind: 'hvac', mode: valueOf(system.category) === 'cooling_only' ? 'cooling' : 'heating',
      record: system, isNew: false }),
    assignSystem: (systemId, zoneId) => { void run(draft => assignSystemZone(draft, systemId, zoneId)) },
    addDistribution: link => setEditor({ kind: 'distribution', record: newDistribution(), isNew: true, link }),
    editDistribution: record => setEditor({ kind: 'distribution', record, isNew: false }),
    deleteZone: zoneId => { void run(draft => removeZone(draft, zoneId)) },
    deleteSystem: systemId => { void run(draft => deleteHvacSystem(draft, systemId)) },
    shareDistribution: (distributionId, systemId) => { void run(draft => setDistributionEquipment(draft, distributionId,
      [...draft.hvacSystems.filter(system => system.distributionIds.includes(distributionId)).map(system => system.id), systemId])) },
  }
  return <section className="audit-job-information audit-contextual-workspace audit-envelope-information audit-mechanical" aria-label="Mechanical assessment">
    <SubsectionNavigation items={sections} selected={section} panelId="audit-mechanical-panel"
      label="Mechanical subsections" onSelect={id => { preference.select(id); body.current?.scrollTo(0, 0) }} />
    <div ref={body} className="audit-info-body audit-scroll-region" id="audit-mechanical-panel"
      role="tabpanel" aria-labelledby={`audit-mechanical-panel-tab-${section}`} tabIndex={0}>
      {preference.error && <p role="alert">{preference.error}</p>}
      <div className="audit-mechanical-heading"><PanelHeading icon={selected.icon} title={section === 'zones' ? 'HVAC zones' : selected.navLabel} subsection={selected.id}>
        {section === 'water' && <button type="button" className="audit-attic-add" disabled={!job}
          onClick={() => setEditor({ kind: 'water', record: newWaterHeater(), isNew: true })}>
          <Icon name="plus" />Add water heater</button>}
        {section === 'zones' && <button type="button" className="audit-attic-add" disabled={!job || busy || snapshot.saving} onClick={actions.addZone}>
          <Icon name="plus" />Add zone</button>}
      </PanelHeading></div>
      {snapshot.status === 'loading' && <p role="status">Loading equipment and Home Layout...</p>}
      {snapshot.readError !== null && <p role="alert">Equipment could not be read.
        <button type="button" className="audit-button audit-button-secondary" onClick={() => { void session.load() }}>Retry</button></p>}
      {snapshot.error !== null && <p role="alert">{snapshot.error instanceof Error ? snapshot.error.message : 'Save failed.'}
        <button type="button" className="audit-button audit-button-secondary" onClick={() => { void session.retry().catch(cause =>
          setNotice(cause instanceof Error ? cause.message : 'Retry failed.')) }}>Review / retry</button></p>}
      {snapshot.review && <div role="alert">A newer audit exists. Your draft remains unsaved.
        <button type="button" className="audit-button" onClick={() => session.applyReviewed()}>Apply reviewed changes</button></div>}
      {notice && <p role="alert">{notice}</p>}
      {section === 'zones' && job && allocation && <ZonesWorkspace job={job} allocation={allocation} actions={actions}
        busy={busy || snapshot.saving} canMap={Boolean(onOpenLayout)} project={project} />}
      {section === 'water' && <>
        <div className="audit-record-list audit-mechanical-list">
          {job?.waterHeaters.map(item => { const image = waterHeaterIllustration(valueOf(item.type)); return <button key={item.id} type="button"
            className="audit-attic-summary audit-attic-assembly-row audit-record-row" data-review-record={recordPath('water', item.id)}
            onClick={() => setEditor({ kind: 'water', record: item, isNew: false })}>
            <span className="audit-record-picture">{image ? <img src={image} alt="" /> : <Icon name="water-heater" />}</span>
            <span className="audit-record-text"><strong>{waterTitle(item)} <RecordRequirement path={recordPath('water', item.id)} /></strong>
              <span>{waterSummary(item) || 'Details not entered'}</span></span>
            <Icon name="next" />
          </button> })}
          {!job?.waterHeaters.length && <div className="audit-empty-types"><h3>What heats the water?</h3>
            <IllustratedChoice label="Add a water heater by type" size="equipment" value={undefined}
              options={catalogs.waterHeaterTypes.map(item => ({ ...item, image: waterHeaterIllustration(item.code) }))}
              onChange={code => { const record = newWaterHeater(); record.type = answered(code); setEditor({ kind: 'water', record, isNew: true }) }} /></div>}
        </div>
      </>}
      {editor && <MechanicalModal key={editor.record.id} editor={editor} session={session}
        snapshot={snapshot} close={() => setEditor(null)} />}
      {zoneEditor && <ZoneModal key={zoneEditor} zoneId={zoneEditor} session={session} snapshot={snapshot}
        close={() => setZoneEditor(null)} />}
    </div>
  </section>
}
