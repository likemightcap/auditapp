import { useEffect, useRef, useState } from 'react'
import { answered, valueOf, type Field, type Measurement } from '../../domain/audit/fields'
import { hvacSchema, improvementSchema, type DistributionSystem, type HvacSystem, type WaterHeater } from '../../domain/audit/model'
import { catalogs, ductLeakageAssumptions } from '../../domain/options/catalogs'
import { AuditRepositoryError } from '../../repositories/AuditRepository'
import { SubsectionNavigation } from '../SubsectionNavigation'
import { ModalHeading } from '../DesignSystem'
import { Icon } from '../Icon'
import { useSubsectionPreference } from '../useSubsectionPreference'
import { formatMeasurement } from '../fields/measurementFormatting'
import { OptionalField, InsulationLayers } from '../envelope/FloorFoundationFields'
import type { AtticSession, AtticSnapshot } from '../envelope/AtticSession'
import { coolingTypes, exact, fuelsForHeating, fuelsForWater, hasTank, heatingTypes, isCombustion,
  isHeatPump, markerOptions, newDistribution, newHvac, newWaterHeater, tonsToBtu, totalLoad,
  validateMechanical, type Mode } from './mechanicalModel'
import '../job-info/job-information.css'
import '../envelope/envelope-information.css'
import '../envelope/floor-foundation.css'
import './mechanical.css'

const sections = [
  { id: 'heating', navLabel: 'Heating', icon: 'hvac-dhw' },
  { id: 'cooling', navLabel: 'Cooling', icon: 'hvac-dhw' },
  { id: 'distribution', navLabel: 'Distribution', icon: 'layout' },
  { id: 'water', navLabel: 'Water Heating', icon: 'home' },
] as const
type Editor = { kind: 'hvac'; mode: 'heating' | 'cooling'; record: HvacSystem; isNew: boolean } |
  { kind: 'distribution'; record: DistributionSystem; isNew: boolean } |
  { kind: 'water'; record: WaterHeater; isNew: boolean }
type Editable = HvacSystem | DistributionSystem | WaterHeater
const selection = <T extends string>(value: T) => answered(value)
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
function Numeric({ label, value, unit, presets, scalar, onChange, onInvalid }: {
  label: string; value: Field<number> | Field<Measurement>; unit?: string
  presets?: readonly number[]; scalar?: boolean
  onChange: (field: Field<number> | Field<Measurement>) => void
  onInvalid: (invalid: boolean) => void
}) {
  const [raw, setRaw] = useState<string | null>(null)
  const [custom, setCustom] = useState(false)
  const [invalid, setInvalid] = useState(false)
  const measured = value.state === 'answered' ? value.value : undefined
  const current = typeof measured === 'number' ? measured :
    measured && measured.kind !== 'range' ? measured.value : undefined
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
  return <div className="audit-attic-association">
    <label>{label}{unit && !label.toLowerCase().includes(unit.toLowerCase()) && ` (${unit})`}
      {(!presets || custom || current !== undefined && !preset) && <input type="text" inputMode="decimal"
        value={shown} aria-invalid={invalid}
        onChange={event => enter(event.target.value)} />}
    </label>
    {presets && <div className="audit-ff-choice" role="group" aria-label={`${label} presets`}>
      {presets.map(number => <button key={number} type="button" aria-pressed={!custom && current === number}
        onClick={() => { setCustom(false); enter(String(number)) }}>{formatMeasurement(number, unit === 'Btu/h' ? 'capacity' : 'decimal')}</button>)}
      <button type="button" aria-pressed={custom} onClick={() => setCustom(true)}>Other / Exact</button>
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
function valueSummary(field: Field<Measurement>, suffix: string, kind: 'capacity' | 'decimal' | 'percentage' = 'decimal') {
  const value = valueOf(field)
  return value && value.kind !== 'range' ? `${formatMeasurement(value.value, kind)} ${suffix}` : null
}
function equipmentTitle(system: HvacSystem) {
  const fuel = valueOf(system.heating.fuel)
  return [fuel && valueOf(system.category) !== 'cooling_only' ? catalogs.fuels.find(item => item.code === fuel)?.label : null,
    catalogs.equipmentTypes.find(item => item.code === valueOf(system.type))?.label ?? 'Equipment'].filter(Boolean).join(' ')
}
function equipmentSummary(system: HvacSystem, mode: 'heating' | 'cooling') {
  const capacity = mode === 'heating' ? system.heating.outputCapacity : system.cooling.capacity
  const efficiency = mode === 'heating' ?
    [valueSummary(system.heating.afue, 'AFUE', 'percentage'), valueSummary(system.heating.hspf2, 'HSPF2'),
      valueSummary(system.heating.hspf, 'HSPF'), valueSummary(system.heating.cop, 'COP')] :
    [valueSummary(system.cooling.seer2, 'SEER2'), valueSummary(system.cooling.seer, 'SEER'),
      valueSummary(system.cooling.eer2, 'EER2'), valueSummary(system.cooling.eer, 'EER'),
      valueSummary(system.cooling.ceer, 'CEER')]
  const measured = valueOf(capacity)
  const capacityText = measured && measured.kind !== 'range'
    ? `${formatMeasurement(measured.value, measured.unit === 'tons' ? 'decimal' : 'capacity')} ${measured.unit === 'tons' ? 'tons' : 'Btu/h'}` : null
  return [capacityText, efficiency.find(Boolean),
    catalogs.mechanicalLocations.find(item => item.code === valueOf(system.equipmentLocation))?.label].filter(Boolean).join(' · ')
}
function LayoutMarker({ kind, marker, snapshot, onChange }: {
  kind: 'heater' | 'condenser' | 'dhw'
  marker: HvacSystem['marker'] | WaterHeater['marker']
  snapshot: AtticSnapshot
  onChange: (marker: HvacSystem['marker'] | WaterHeater['marker'], floorName: string | null) => void
}) {
  const options = markerOptions(snapshot.layout, kind)
  if (!options.length && !marker) return null
  const selected = options.find(item => item.layoutId === marker?.layoutId &&
    item.floorId === marker.floorId && item.objectId === marker.objectId)
  return <label className="audit-attic-association">From Home Layout
    <select value={selected ? `${selected.floorId}:${selected.objectId}` : ''}
      onChange={event => {
        const found = options.find(item => `${item.floorId}:${item.objectId}` === event.target.value)
        const floor = snapshot.layout?.project.floors.find(item => item.id === found?.floorId)
        onChange(found ? { layoutId: found.layoutId, floorId: found.floorId, objectId: found.objectId, type: kind } : null,
          floor?.name ?? null)
      }}>
      <option value="">Manual / No marker</option>
      {options.map(item => <option key={`${item.floorId}:${item.objectId}`}
        value={`${item.floorId}:${item.objectId}`}>{item.label}</option>)}
    </select>
    {marker && !selected && <small role="alert">Saved marker no longer matches this Home Layout. Remove or select another before saving.</small>}
  </label>
}
function HvacFields({ record, mode, snapshot, update, number }: {
  record: HvacSystem; mode: 'heating' | 'cooling'; snapshot: AtticSnapshot
  update: (mutate: (item: HvacSystem) => void) => void
  number: (label: string, value: Field<number> | Field<Measurement>,
    change: (field: Field<number> | Field<Measurement>) => void, unit?: string,
    presets?: readonly number[], scalar?: boolean) => React.ReactNode
}) {
  const type = valueOf(record.type)
  const combustion = isCombustion(record)
  const identity = record.identity
  const hasHeating = valueOf(record.category) !== 'cooling_only'
  const hasCooling = valueOf(record.category) !== 'heating_only'
  const pump = isHeatPump(record)
  const dualCapable = pump || ['furnace_ac', 'furnace_heat_pump', 'packaged_furnace_ac'].includes(type ?? '')
  const ducted = type === undefined || [
    'furnace', 'furnace_ac', 'furnace_heat_pump', 'electric_furnace', 'packaged_furnace_ac',
    'central_ac', 'central_heat_pump', 'geothermal', 'packaged_heat_pump', 'packaged_ac',
  ].includes(type)
  const [coolingUnit, setCoolingUnit] = useState<'tons' | 'btu_per_hour'>(
    valueOf(record.cooling.capacity)?.unit === 'btu_per_hour' ? 'btu_per_hour' : 'tons')
  return <>
    {choice('Equipment type', record.type, field => update(item => { item.type = field;
      if (valueOf(item.heating.fuel) && !fuelsForHeating(valueOf(field)).some(option => option.code === valueOf(item.heating.fuel)))
        item.heating.fuel = { state: 'unanswered' }
    }), mode === 'heating' ? heatingTypes : coolingTypes)}
    {dualCapable && choice('Functions', record.category, field => update(item => { item.category = field }),
      catalogs.equipmentCategories)}
    {hasHeating && choice('Heating fuel', record.heating.fuel, field => update(item => { item.heating.fuel = field }),
      fuelsForHeating(type))}
    <LayoutMarker kind={mode === 'heating' ? 'heater' : 'condenser'} marker={record.marker}
      snapshot={snapshot} onChange={(marker, floor) => update(item => {
        item.marker = marker as HvacSystem['marker']
        if (floor) {
          const location = catalogs.mechanicalLocations.find(option =>
            option.label.toLowerCase() === floor.toLowerCase())
          if (location && item.equipmentLocation.state === 'unanswered') item.equipmentLocation = selection(location.code)
        }
      })} />
    {choice('Equipment location', record.equipmentLocation, field => update(item => { item.equipmentLocation = field }),
      catalogs.mechanicalLocations)}
    {choice('Condition', record.condition, field => update(item => { item.condition = field }), catalogs.equipmentConditions)}
    {(['manufacturer', 'model', 'serialNumber'] as const).map(key =>
      <OptionalField key={key} label={key === 'model' ? 'Model number' : key === 'serialNumber' ? 'Serial number' : 'Manufacturer'}
        value={identity[key]} onChange={field => update(item => { item.identity[key] = field })} />)}
    {number('Installation Year', identity.modelYear, field => update(item => { item.identity.modelYear = field as Field<number> }))}
    {number('Approximate age', identity.approximateAgeYears,
      field => update(item => { item.identity.approximateAgeYears = field as Field<number> }), 'years', undefined, true)}
    {hasHeating && <>
      {combustion && <div className="audit-attic-association">Condensing equipment
        <div className="audit-ff-choice" role="group" aria-label="Condensing equipment">
          {([['yes', true], ['no', false]] as const).map(([label, value]) =>
            <button type="button" key={label} aria-pressed={valueOf(record.heating.condensing) === value}
              onClick={() => update(item => { item.heating.condensing = answered(value) })}>{label}</button>)}
          <button type="button" aria-pressed={record.heating.condensing.state === 'not_observed'}
            onClick={() => update(item => { item.heating.condensing = { state: 'not_observed', reason: '' } })}>
            Not observed</button>
        </div>
      </div>}
      {number('Input capacity', record.heating.inputCapacity,
        field => update(item => { item.heating.inputCapacity = field as Field<Measurement & { unit: 'btu_per_hour' | 'tons' }> }),
        'Btu/h', heatCapacity)}
      {number('Output capacity', record.heating.outputCapacity,
        field => update(item => { item.heating.outputCapacity = field as Field<Measurement & { unit: 'btu_per_hour' | 'tons' }> }),
        'Btu/h', heatCapacity)}
      {number('Heating load served', record.heatingLoadPercent,
        field => update(item => { item.heatingLoadPercent = field as Field<number> }), '%', [25, 50, 75, 100], true)}
      {combustion && choice('Venting', record.heating.venting,
        field => update(item => { item.heating.venting = field }), catalogs.ventingTypes)}
      {combustion && number('AFUE', record.heating.afue,
        field => update(item => { item.heating.afue = field as Field<Measurement & { unit: 'percent' }> }),
        '%', [80, 90, 92, 95, 96, 98])}
      {pump && <>
        {number('HSPF', record.heating.hspf,
          field => update(item => { item.heating.hspf = field as Field<Measurement & { unit: 'btu_per_wh' }> }), 'Btu/Wh')}
        {number('HSPF2', record.heating.hspf2,
          field => update(item => { item.heating.hspf2 = field as Field<Measurement & { unit: 'btu_per_wh' }> }), 'Btu/Wh')}
        {number('COP', record.heating.cop,
          field => update(item => { item.heating.cop = field as Field<Measurement & { unit: 'ratio' }> }), 'COP')}
      </>}
    </>}
    {hasCooling && <>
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
      {number('Cooling load served', record.coolingLoadPercent,
        field => update(item => { item.coolingLoadPercent = field as Field<number> }), '%', [25, 50, 75, 100], true)}
      {(['seer', 'seer2', 'eer', 'eer2', 'ceer'] as const)
        .filter(key => key === 'ceer'
          ? ['room_ac', 'through_wall_ac', 'portable_ac'].includes(type ?? '')
          : key === 'seer' || key === 'seer2'
            ? !['room_ac', 'through_wall_ac', 'portable_ac', 'evaporative'].includes(type ?? '')
            : type !== 'evaporative')
        .map(key =>
        <div key={key}>{number(key.toUpperCase(), record.cooling[key],
          field => update(item => { item.cooling[key] = field as Field<Measurement & { unit: 'btu_per_wh' }> }),
          key.toUpperCase())}</div>)}
    </>}
    {ducted && choice('Airflow direction', record.flow, field => update(item => { item.flow = field }), catalogs.flowDirections)}
    {ducted && number('Filter width', record.filterWidth,
      field => update(item => { item.filterWidth = field as Field<Measurement & { unit: 'ft' | 'in' }> }), 'in')}
    {number('Zone area', record.zoneArea,
      field => update(item => { item.zoneArea = field as Field<Measurement & { unit: 'sq_ft' }> }), 'sq ft')}
    {(['height', 'width', 'depth'] as const).map(key =>
      <div key={key}>{number(`Equipment ${key}`, record.dimensions[key],
        field => update(item => { item.dimensions[key] = field as Field<Measurement & { unit: 'ft' | 'in' }> }), 'in')}</div>)}
    <fieldset className="audit-attic-mapped audit-mechanical-wide"><legend>Shared distribution systems</legend>
      {snapshot.draft?.distributionSystems.map(item => <label key={item.id} className="audit-attic-object">
        <input type="checkbox" checked={record.distributionIds.includes(item.id)}
          onChange={event => update(system => { system.distributionIds = event.target.checked
            ? [...system.distributionIds, item.id] : system.distributionIds.filter(id => id !== item.id) })} />
        {valueOf(item.type) ? catalogs.distributionTypes.find(option => option.code === valueOf(item.type))?.label : 'Distribution system'}
      </label>)}
      {!snapshot.draft?.distributionSystems.length && <small>Add a distribution system in the Distribution tab.</small>}
    </fieldset>
    <OptionalField label="Equipment notes" value={record.notes}
      onChange={field => update(item => { item.notes = field })} multiline />
  </>
}
function DistributionFields({ record, snapshot, update, number, invalid }: {
  record: DistributionSystem; snapshot: AtticSnapshot
  update: (mutate: (item: DistributionSystem) => void) => void
  number: (label: string, value: Field<number> | Field<Measurement>,
    change: (field: Field<number> | Field<Measurement>) => void, unit?: string,
    presets?: readonly number[], scalar?: boolean) => React.ReactNode
  invalid: (key: string, bad: boolean) => void
}) {
  const ducted = valueOf(record.type) === 'ducted' || record.type.state === 'unanswered'
  return <>
    {choice('Distribution type', record.type, field => update(item => { item.type = field }), catalogs.distributionTypes)}
    <fieldset className="audit-attic-mapped audit-mechanical-wide"><legend>Associated equipment</legend>
      {snapshot.draft?.hvacSystems.map(system => <label key={system.id} className="audit-attic-object">
        <input type="checkbox" checked={system.distributionIds.includes(record.id)} disabled readOnly />
        {equipmentTitle(system)}
      </label>)}
      <small>Link equipment from its Heating or Cooling modal.</small>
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
    {choice('Water heater type', record.type, field => update(item => {
      item.type = field
      if (valueOf(item.fuel) && !fuelsForWater(valueOf(field)).some(option => option.code === valueOf(item.fuel)))
        item.fuel = { state: 'unanswered' }
    }), catalogs.waterHeaterTypes)}
    {choice('Fuel', record.fuel, field => update(item => { item.fuel = field }), fuelsForWater(type))}
    <LayoutMarker kind="dhw" marker={record.marker} snapshot={snapshot}
      onChange={(marker, floor) => update(item => {
        item.marker = marker as WaterHeater['marker']
        const location = catalogs.mechanicalLocations.find(option =>
          option.label.toLowerCase() === floor?.toLowerCase())
        if (location && item.equipmentLocation.state === 'unanswered') item.equipmentLocation = selection(location.code)
      })} />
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
  const [replacement, setReplacement] = useState(() => editor.kind !== 'distribution'
    ? structuredClone(snapshot.draft?.improvements.find(item => valueOf(item.targetEntityId) === editor.record.id)
      ?? null) : null)
  const [invalid, setInvalid] = useState<Record<string, boolean>>({})
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [confirm, setConfirm] = useState(false)
  const lock = useRef(false)
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const element = dialog.current
    const previousFocus = document.activeElement
    element?.showModal()
    const prevent = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = '' }
    window.addEventListener('beforeunload', prevent)
    return () => {
      window.removeEventListener('beforeunload', prevent)
      element?.close()
      queueMicrotask(() => {
        if (previousFocus instanceof HTMLElement && previousFocus.isConnected) previousFocus.focus({ preventScroll: true })
        else document.querySelector<HTMLButtonElement>('.audit-mechanical-heading .audit-attic-add')?.focus({ preventScroll: true })
      })
    }
  }, [])
  const modify = <T extends Editable>(mutate: (item: T) => void) => setRecord(previous => {
    const next = structuredClone(previous) as T
    mutate(next)
    return next
  })
  const invalidField = (key: string, bad: boolean) => setInvalid(previous => ({ ...previous, [key]: bad }))
  const number = (label: string, value: Field<number> | Field<Measurement>,
    change: (field: Field<number> | Field<Measurement>) => void, unit?: string, presets?: readonly number[],
    scalar?: boolean) =>
    <Numeric label={label} value={value} unit={unit} presets={presets} scalar={scalar} onChange={change}
      onInvalid={bad => invalidField(label, bad)} />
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
          if (editor.kind === 'hvac' && job.waterHeaters.some(item => valueOf(item.boilerId) === record.id))
            throw new Error('Unlink associated water heaters before deleting this boiler.')
          if (editor.kind === 'hvac' && job.improvements.some(item => valueOf(item.targetEntityId) === record.id))
            throw new Error('Remove the linked replacement plan before deleting this HVAC system.')
          if (editor.kind === 'water' && job.improvements.some(item => valueOf(item.targetEntityId) === record.id))
            throw new Error('Remove the linked replacement plan before deleting this water heater.')
          if (index < 0) throw new Error('Unsaved equipment cannot be deleted.')
          list.splice(index, 1)
        } else {
          if ('marker' in record && record.marker) {
            const marker = record.marker
            const found = snapshot.layout?.id === marker.layoutId && snapshot.layout.project.floors.some(floor =>
              floor.id === marker.floorId && floor.entities.some(entity =>
                entity.id === marker.objectId && entity.type === marker.type))
            if (!found) throw new Error('The saved Home Layout marker is unavailable. Remove or select another.')
          }
          if (editor.kind === 'hvac') {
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
  const title = editor.kind === 'hvac' ? equipmentTitle(record as HvacSystem) :
    editor.kind === 'water' ? 'Water heater' : 'Distribution system'
  const proposed = replacement?.proposedEquipment
  return <dialog ref={dialog} className={`audit-attic-modal audit-mechanical-modal${editor.kind === 'hvac' ? ' audit-design-modal' : ''}`} aria-labelledby="audit-mechanical-modal-title"
    onCancel={event => { if (saving) event.preventDefault(); else close() }}>
    <header className="audit-attic-modal-header"><ModalHeading id="audit-mechanical-modal-title" title={title}
      icon={editor.kind === 'water' ? 'water-heater' : editor.kind === 'distribution' ? 'layout' : 'hvac-dhw'}
      subtitle={editor.kind === 'hvac' ? 'Heating and cooling equipment' : 'Mechanical equipment'} />
      <button type="button" className="audit-attic-modal-close" aria-label="Close without saving"
        disabled={saving} onClick={close}><Icon name="close" /></button></header>
    <div className="audit-attic-modal-body">
      {editor.kind === 'hvac' ? <HvacFields record={record as HvacSystem} mode={editor.mode} snapshot={snapshot}
        update={mutate => modify<HvacSystem>(mutate)} number={number} /> :
        editor.kind === 'distribution' ? <DistributionFields record={record as DistributionSystem}
          snapshot={snapshot} update={mutate => modify<DistributionSystem>(mutate)}
          number={number} invalid={invalidField} /> :
          <WaterFields record={record as WaterHeater} snapshot={snapshot}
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
        <Icon name="check" />{saving ? 'Saving...' : 'Save equipment'}</button>
    </footer>
  </dialog>
}
export function MechanicalInformation({ session, snapshot }: { session: AtticSession; snapshot: AtticSnapshot }) {
  const preference = useSubsectionPreference<Mode>(session.id, 'hvac-dhw', sections, 'heating')
  const section = preference.selected
  const [editor, setEditor] = useState<Editor | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const body = useRef<HTMLDivElement>(null)
  const job = snapshot.draft
  const hvac = job?.hvacSystems.filter(item => section === 'heating'
    ? valueOf(item.category) !== 'cooling_only' : valueOf(item.category) !== 'heating_only') ?? []
  const entries = section === 'distribution' ? job?.distributionSystems ?? [] :
    section === 'water' ? job?.waterHeaters ?? [] : hvac
  const add = () => setEditor(section === 'heating' || section === 'cooling'
    ? { kind: 'hvac', mode: section, record: newHvac(section), isNew: true } :
      section === 'distribution' ? { kind: 'distribution', record: newDistribution(), isNew: true } :
        { kind: 'water', record: newWaterHeater(), isNew: true })
  return <section className="audit-job-information audit-envelope-information audit-mechanical" aria-label="Mechanical assessment">
    <SubsectionNavigation items={sections} selected={section} panelId="audit-mechanical-panel"
      label="Mechanical subsections" onSelect={id => { preference.select(id); body.current?.scrollTo(0, 0) }} />
    <div ref={body} className="audit-info-body audit-scroll-region" id="audit-mechanical-panel"
      role="tabpanel" aria-labelledby={`audit-mechanical-panel-tab-${section}`} tabIndex={0}>
      {preference.error && <p role="alert">{preference.error}</p>}
      <div className="audit-mechanical-heading"><h2>{sections.find(item => item.id === section)?.navLabel}</h2>
        <button type="button" className="audit-attic-add" disabled={!job} onClick={add}>
          Add {section === 'distribution' ? 'distribution system' : section === 'water' ? 'water heater' : 'equipment'}
        </button></div>
      {snapshot.status === 'loading' && <p role="status">Loading equipment and Home Layout...</p>}
      {snapshot.readError !== null && <p role="alert">Equipment could not be read.
        <button type="button" onClick={() => { void session.load() }}>Retry</button></p>}
      {snapshot.error !== null && <p role="alert">{snapshot.error instanceof Error ? snapshot.error.message : 'Save failed.'}
        <button type="button" onClick={() => { void session.retry().catch(cause =>
          setNotice(cause instanceof Error ? cause.message : 'Retry failed.')) }}>Review / retry</button></p>}
      {snapshot.review && <div role="alert">A newer audit exists. Your draft remains unsaved.
        <button type="button" onClick={() => session.applyReviewed()}>Apply reviewed changes</button></div>}
      {notice && <p role="alert">{notice}</p>}
      {(section === 'heating' || section === 'cooling') && <div className="audit-mechanical-overview">
        <strong>{hvac.length} {section} {hvac.length === 1 ? 'system' : 'systems'}</strong>
        <span>{hvac.some(item => (section === 'heating' ? item.heatingLoadPercent : item.coolingLoadPercent).state === 'answered')
          ? `${formatMeasurement(totalLoad(job?.hvacSystems ?? [], section), 'percentage')}% load allocated` : 'Load allocation not entered'}
          {section === 'heating' && hvac.length > 0 && totalLoad(job?.hvacSystems ?? [], section) !== 100 && ' · target 100%'}
          {section === 'cooling' && ' · partial cooling allowed'}</span>
      </div>}
      {section === 'distribution' && <div className="audit-mechanical-overview">
        <strong>{entries.length} distribution {entries.length === 1 ? 'system' : 'systems'}</strong></div>}
      {section === 'water' && <div className="audit-mechanical-overview">
        <strong>{entries.length} water {entries.length === 1 ? 'heater' : 'heaters'}</strong></div>}
      <div className="audit-mechanical-list">
        {entries.map(item => <button key={item.id} type="button" className="audit-attic-summary audit-attic-assembly-row"
          onClick={() => setEditor(section === 'distribution'
            ? { kind: 'distribution', record: item as DistributionSystem, isNew: false } :
              section === 'water' ? { kind: 'water', record: item as WaterHeater, isNew: false } :
                { kind: 'hvac', mode: section, record: item as HvacSystem, isNew: false })}>
          <strong>{section === 'distribution'
            ? catalogs.distributionTypes.find(option => option.code === valueOf((item as DistributionSystem).type))?.label ?? 'Distribution system'
            : section === 'water' ? [catalogs.fuels.find(option => option.code === valueOf((item as WaterHeater).fuel))?.label,
              catalogs.waterHeaterTypes.find(option => option.code === valueOf((item as WaterHeater).type))?.label ?? 'Water heater'].filter(Boolean).join(' ')
              : equipmentTitle(item as HvacSystem)}</strong>
          <span>{section === 'distribution'
            ? `${(item as DistributionSystem).supplyLocations.length} supply · ${(item as DistributionSystem).returnLocations.length} return locations`
            : section === 'water' ? [valueSummary((item as WaterHeater).tankCapacity, 'gallons'),
              valueSummary((item as WaterHeater).uef, 'UEF'),
              catalogs.mechanicalLocations.find(option => option.code === valueOf((item as WaterHeater).equipmentLocation))?.label]
              .filter(Boolean).join(' · ')
              : equipmentSummary(item as HvacSystem, section)}</span>
        </button>)}
        {!entries.length && <p className="audit-attic-muted">No {sections.find(item => item.id === section)?.navLabel.toLowerCase()} recorded.</p>}
      </div>
      {editor && <MechanicalModal key={editor.record.id} editor={editor} session={session}
        snapshot={snapshot} close={() => setEditor(null)} />}
    </div>
    <div className="audit-info-savebar" data-save-state={snapshot.saving ? 'saving' : snapshot.error ? 'error' : snapshot.saved ? 'saved' : 'loaded'}>
      <span role="status">{snapshot.saving ? 'Saving equipment...' : snapshot.error ? 'Save failed. Entries retained.' :
        snapshot.saved ? 'Saved locally.' : 'Local equipment record loaded.'}</span>
    </div>
  </section>
}
