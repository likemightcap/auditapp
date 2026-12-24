import { useState } from 'react'
import { answered, valueOf, type Field, type Measurement } from '../../domain/audit/fields'
import { hvacSchema, improvementSchema, type AuditJob, type HvacSystem } from '../../domain/audit/model'
import { coolingTypes, deleteHvacSystem, heatingTypes, setEquipmentCategory, setEquipmentType } from '../../domain/hvac/equipment'
import { equipmentLoad, modeSystems, zoneAllocation, zoneLabel } from '../../domain/hvac/zones'
import { catalogs } from '../../domain/options/catalogs'
import { ModalHeading } from '../DesignSystem'
import type { AtticSession, AtticSnapshot } from '../envelope/AtticSession'
import { unanswered } from '../envelope/InsulationEntry'
import { ChoiceEntry, MeasureEntry, TextEntry, YesNoEntry } from '../fields/Entries'
import { Icon } from '../Icon'
import { equipmentIllustration } from '../illustrations'
import { EntryGroup, MoreDetails, RecordCard } from '../RecordCard'
import { useEditingDialog } from '../useEditingDialog'
import { useRecordEditor } from '../useRecordEditor'
import { InstallationYear, TypePicture } from './EquipmentInputs'
import { equipmentIdentity, exact, fuelsForHeating, hasSeparateComponents, isCombustion, isHeatPump, tonsToBtu, validateMechanical } from './mechanicalModel'
import { ageText, capacityText, efficiencyText, equipmentTitle, hvacRecordPath, percentText } from './mechanicalPresentation'
import { applyNameplate } from './nameplate/applyNameplate'
import { NameplateScanner } from './nameplate/NameplateScanner'

type Part = 'heating' | 'cooling'
type Capacity = HvacSystem['heating']['outputCapacity']
type Improvement = AuditJob['improvements'][number]
const list = (job: AuditJob) => job.hvacSystems
const ductedTypes = new Set(['furnace', 'furnace_ac', 'furnace_heat_pump', 'electric_furnace', 'packaged_furnace_ac', 'central_ac', 'central_heat_pump',
  'geothermal', 'packaged_heat_pump', 'packaged_ac'])
const roomCooling = ['room_ac', 'through_wall_ac', 'portable_ac']
export const isDucted = (system: HvacSystem) => { const type = valueOf(system.type); return type === undefined || ductedTypes.has(type) }
const heats = (system: HvacSystem) => valueOf(system.category) !== 'cooling_only'
const cools = (system: HvacSystem) => valueOf(system.category) !== 'heating_only'
const allTypes = [...heatingTypes, ...coolingTypes.filter(item => !heatingTypes.some(other => other.code === item.code))]
const identityKeys = { manufacturer: 'Manufacturer', model: 'Model number', serialNumber: 'Serial number' } as const
// Kept on the record but not part of the equipment as it is described now.
function setAside(system: HvacSystem) {
  const entered = (value: unknown): boolean => value !== null && typeof value === 'object' && ('state' in value ? (value as Field<unknown>).state === 'answered' : Object.values(value).some(entered))
  return [!heats(system) && entered(system.heating) && 'heating', !cools(system) && entered(system.cooling) && 'cooling'].filter(Boolean)
}

/** Capacity keeps the unit it was read in. Switching units converts the number and says so. */
function CapacityEntry({ label, value, unit, onUnit, presets, path, onChange, onInvalid }: {
  label: string; value: Capacity; unit: 'btu_per_hour' | 'tons'; onUnit?: (unit: 'btu_per_hour' | 'tons') => void; presets?: readonly number[]; path: string
  onChange: (field: Capacity) => void; onInvalid: (invalid: boolean) => void
}) {
  return <MeasureEntry label={label} unit={unit} unitLabel={unit === 'tons' ? 'tons' : 'Btu/h'} value={value} presets={presets} path={path} onInvalid={onInvalid} onChange={onChange}
    presetLabel={item => unit === 'tons' ? String(item) : `${item / 1000}k`}
    action={onUnit && <button type="button" className="audit-entry-use" onClick={() => {
      const next = unit === 'tons' ? 'btu_per_hour' : 'tons', saved = valueOf(value)
      if (saved && saved.kind !== 'range') onChange(exact(next === 'btu_per_hour' ? tonsToBtu(saved.value) : saved.value / 12000, next) as Capacity)
      onUnit(next)
    }}>Use {unit === 'tons' ? 'Btu/h' : 'tons'}</button>}
    note={onUnit ? '1 ton = 12,000 Btu/h. Switching converts the number.' : undefined} />
}

export function EquipmentCard({ system, open, isNew, session, snapshot, onOpen, onClose, distribution }: {
  system: HvacSystem; open: boolean; isNew: boolean; session: AtticSession; snapshot: AtticSnapshot; onOpen: () => void; onClose: () => void
  distribution?: React.ReactNode
}) {
  const [problem, setProblem] = useState<string | null>(null)
  const [details, setDetails] = useState(false)
  const [scanning, setScanning] = useState<Part | null>(null)
  // Rebuilds inputs after a scan so they show the confirmed values and units.
  const [scans, setScans] = useState(0)
  const editor = useRecordEditor({ session, snapshot, list, initial: system, isNew, keepUntouched: valueOf(system.type) !== undefined })
  const { record, check } = editor
  const [coolingUnit, setCoolingUnit] = useState<'tons' | 'btu_per_hour'>(valueOf(record.cooling.capacity)?.unit ?? 'tons')
  const attempt = (action: () => void) => { try { action(); setProblem(null) } catch (cause) { setProblem(cause instanceof Error ? cause.message : 'That change could not be saved.') } }
  // A change that conflicts with the rest of the record is refused as a whole, with the reason.
  const modify = (mutate: (item: HvacSystem, job: AuditJob) => void) => attempt(() => editor.modify((item, _, job) => {
    mutate(item, job)
    validateMechanical(job.hvacSystems.some(other => other.id === item.id) ? job : { ...job, hvacSystems: [...job.hvacSystems, item] })
  }))
  const path = hvacRecordPath(record.id)
  const type = valueOf(record.type), separate = hasSeparateComponents(record), pump = isHeatPump(record), burns = isCombustion(record)
  const hasHeating = heats(record), hasCooling = cools(record), ducted = isDucted(record)
  const dualCapable = !type || pump || separate || type === 'other'
  const heatIdentity = equipmentIdentity(record, 'heating'), coolIdentity = equipmentIdentity(record, 'cooling')
  const aside = setAside(record)
  const summary = (part: Part) => [ageText(record, part), capacityText(part === 'heating' ? record.heating.outputCapacity : record.cooling.capacity), efficiencyText(record, part)].filter(Boolean).join(', ')
  const facts = separate || hasHeating && hasCooling
    ? [hasHeating && summary('heating') && `Heating: ${summary('heating')}`, hasCooling && summary('cooling') && `Cooling: ${summary('cooling')}`] : [summary(hasHeating ? 'heating' : 'cooling')]
  const age = (part: Part) => {
    const identity = part === 'heating' ? heatIdentity : coolIdentity, year = valueOf(identity.modelYear)
    return <MeasureEntry label={separate ? `${part === 'heating' ? 'Heating' : 'Cooling'} equipment age` : 'Equipment age'} unitLabel="years" scalar max={150} value={identity.approximateAgeYears}
      onInvalid={check(`${part}-age`)} note={year !== undefined ? `Installed ${year}` : undefined}
      onChange={field => modify(next => { equipmentIdentity(next, part).approximateAgeYears = field })} />
  }
  const missingAge = (part: Part) => { const identity = equipmentIdentity(record, part); return unanswered(identity.approximateAgeYears) && unanswered(identity.modelYear) }
  const percent = (part: Part, key: 'afue' | 'hspf' | 'hspf2' | 'cop' | 'seer' | 'seer2' | 'eer' | 'eer2' | 'ceer', label: string, unit: string, unitLabel: string, presets?: readonly number[], max?: number) => {
    const group = record[part] as unknown as Record<string, Field<Measurement>>
    return <MeasureEntry key={key} label={label} unit={unit} unitLabel={unitLabel} value={group[key]} presets={presets} max={max} path={`${path}/${part}/${key}`} onInvalid={check(key)}
      onChange={field => modify(next => { (next[part] as unknown as Record<string, unknown>)[key] = field })} />
  }
  const heading = (part: Part) => <header className="audit-equipment-heading"><h4><Icon name={part === 'heating' ? 'flame' : 'airflow'} />{part === 'heating' ? 'Heating' : 'Cooling'}</h4>
    {(separate || part === (hasHeating ? 'heating' : 'cooling')) && <button type="button" className="audit-button audit-button-secondary" onClick={() => setScanning(part)}><Icon name="scan" />Scan {separate ? part : ''} nameplate</button>}</header>
  const location = <ChoiceEntry label="Equipment location" select options={catalogs.mechanicalLocations} value={record.equipmentLocation} path={`${path}/equipmentLocation`} onChange={field => modify(next => { next.equipmentLocation = field })} />
  const airflow = ducted && <ChoiceEntry label="Airflow direction" options={catalogs.flowDirections} value={record.flow} onChange={field => modify(next => { next.flow = field })} />
  return <><RecordCard path={path} title={isNew && !type ? 'New equipment' : equipmentTitle(record)} subtitle="Saves as you go" icon="hvac-dhw" picture={equipmentIllustration(type)}
    open={open} isNew={isNew} changed={editor.changed} blocked={editor.blocked}
    facts={facts} value={null}
    missing={[!type && 'equipment type', hasHeating && unanswered(record.heating.fuel) && 'fuel', hasHeating && missingAge('heating') && (separate ? 'heating age' : 'age'), hasHeating && unanswered(record.heating.outputCapacity) && (hasCooling ? 'heating capacity' : 'capacity'),
      hasCooling && (separate || !hasHeating) && missingAge('cooling') && (separate ? 'cooling age' : 'age'), hasCooling && unanswered(record.cooling.capacity) && (hasHeating ? 'cooling capacity' : 'capacity')]}
    onOpen={onOpen} onDone={() => { editor.finish(); onClose() }} onCancel={() => { setProblem(null); if (isNew) { editor.remove(); onClose() } else editor.undo() }}
    onDelete={() => attempt(() => { session.edit(job => deleteHvacSystem(job, record.id)); onClose() })} deleteNote="Delete this equipment and any distribution only it uses?">
    <div className="audit-equipment-form" key={scans}>
      {problem && <p className="audit-field-error" role="alert">{problem}</p>}
      <EntryGroup>
        <TypePicture label="Equipment type" value={record.type} image={equipmentIllustration} options={allTypes}
          onChange={field => modify(next => { const code = valueOf(field); if (code) setEquipmentType(next, code); else next.type = field })} />
        {dualCapable && <ChoiceEntry label="Provides" wide options={catalogs.equipmentCategories} value={record.category} onChange={field => modify(next => setEquipmentCategory(next, field))} />}
      </EntryGroup>
      {aside.length > 0 && <p className="audit-entry-note">Saved {aside.join(' and ')} details are kept and return if this equipment provides {aside.join(' and ')} again.</p>}
      {hasHeating && <section className="audit-equipment-part" data-part="heating" aria-label="Heating">{heading('heating')}<EntryGroup>
        <ChoiceEntry label="Fuel type" options={fuelsForHeating(type)} value={record.heating.fuel} path={`${path}/heating/fuel`} onChange={field => modify(next => { next.heating.fuel = field })} />
        {age('heating')}{airflow}{location}
        {burns && <YesNoEntry label="Condensing" yes="Condensing" no="Non-condensing" value={record.heating.condensing} path={`${path}/heating/condensing`} onChange={field => modify(next => { next.heating.condensing = field })} />}
        {burns && <ChoiceEntry label="Venting type" options={catalogs.ventingTypes} value={record.heating.venting} path={`${path}/heating/venting`} onChange={field => modify(next => { next.heating.venting = field })} />}
        <CapacityEntry label="Output capacity" value={record.heating.outputCapacity} unit={valueOf(record.heating.outputCapacity)?.unit ?? 'btu_per_hour'} path={`${path}/heating/outputCapacity`}
          presets={valueOf(record.heating.outputCapacity)?.unit === 'tons' ? undefined : [40000, 60000, 80000, 100000, 120000]} onInvalid={check('output')} onChange={field => modify(next => { next.heating.outputCapacity = field })} />
        {(burns || record.heating.afue.state !== 'unanswered') && percent('heating', 'afue', 'AFUE', 'percent', '%', [80, 90, 92, 95, 96], 100)}
        {(pump || type === 'furnace_heat_pump') && <>{percent('heating', 'hspf2', 'HSPF2', 'btu_per_wh', 'Btu/Wh')}{percent('heating', 'hspf', 'HSPF', 'btu_per_wh', 'Btu/Wh')}{percent('heating', 'cop', 'COP', 'ratio', 'COP')}</>}
      </EntryGroup></section>}
      {hasCooling && <section className="audit-equipment-part" data-part="cooling" aria-label="Cooling">{heading('cooling')}<EntryGroup>
        {(separate || !hasHeating) && age('cooling')}{!hasHeating && <>{location}{airflow}</>}
        <CapacityEntry label="Cooling capacity" value={record.cooling.capacity} unit={coolingUnit} onUnit={setCoolingUnit} path={`${path}/cooling/capacity`}
          presets={coolingUnit === 'tons' ? roomCooling.includes(type ?? '') ? [0.5, 0.75, 1, 1.5] : [1.5, 2, 2.5, 3, 3.5, 4, 5] : undefined} onInvalid={check('cooling-capacity')} onChange={field => modify(next => { next.cooling.capacity = field })} />
        {type !== 'evaporative' && <>
          {!roomCooling.includes(type ?? '') && <>{percent('cooling', 'seer2', 'SEER2', 'btu_per_wh', 'SEER2')}{percent('cooling', 'seer', 'SEER', 'btu_per_wh', 'SEER')}</>}
          {roomCooling.includes(type ?? '') && percent('cooling', 'ceer', 'CEER', 'btu_per_wh', 'CEER')}
          {percent('cooling', 'eer2', 'EER2', 'btu_per_wh', 'EER2')}{percent('cooling', 'eer', 'EER', 'btu_per_wh', 'EER')}</>}
      </EntryGroup>{hasHeating && !separate && <p className="audit-entry-note">Heating and cooling come from the same unit, so age and nameplate details are shared.</p>}</section>}
      <ZoneLoads record={record} snapshot={snapshot} modify={modify} check={check} />
      {!isNew && distribution}
      <div className="audit-equipment-more"><button type="button" className="audit-button audit-button-secondary" onClick={() => setDetails(true)}><Icon name="more" />More details</button>
        <span>Manufacturer, model and serial numbers, size, filter, condition and replacement plans</span></div>
    </div>
  </RecordCard>
    {details && <EquipmentDetails record={record} snapshot={snapshot} onClose={() => setDetails(false)} onSave={(next, plan) => {
      modify((item, job) => {
        Object.assign(item, structuredClone(next))
        const index = job.improvements.findIndex(entry => valueOf(entry.targetEntityId) === item.id)
        if (index >= 0) job.improvements.splice(index, 1, ...(plan ? [plan] : []))
        else if (plan) job.improvements.push(plan)
      })
      setScans(count => count + 1); setDetails(false)
    }} />}
    {scanning && <NameplateScanner separate={separate} item={{ kind: 'hvac', record, target: scanning }} onClose={() => setScanning(null)}
      onApply={(target, values) => {
        modify(next => applyNameplate({ kind: 'hvac', record: next, target }, values))
        if (values.has('coolingCapacity')) setCoolingUnit('btu_per_hour')
        setScans(count => count + 1); setScanning(null)
      }} />}
  </>
}

function ZoneLoads({ record, snapshot, modify, check }: {
  record: HvacSystem; snapshot: AtticSnapshot; modify: (mutate: (item: HvacSystem) => void) => void; check: (key: string) => (invalid: boolean) => void
}) {
  const job = snapshot.draft
  if (!job) return null
  const draft = { ...job, hvacSystems: [...job.hvacSystems.filter(item => item.id !== record.id), record] }
  const allocation = zoneAllocation(draft, snapshot.layout?.project)
  const zoneId = valueOf(record.hvacZoneId), zone = allocation.zones.find(item => item.zone.id === zoneId)
  const parts = (['heating', 'cooling'] as const).filter(part => part === 'heating' ? heats(record) : cools(record))
  const shared = parts.filter(part => zone && modeSystems(draft, zone.zone.id, part).length > 1)
  return <MoreDetails label={zone ? `${zoneLabel(zone.number)} and load served` : 'Zone and load served'} open={shared.some(part => record[part === 'heating' ? 'zoneHeatingSharePercent' : 'zoneCoolingSharePercent'].state === 'unanswered') && shared.length > 0}>
    <EntryGroup>
      {job.hvacZones.length > 0 && <ChoiceEntry label="Serves" select observations={false} value={record.hvacZoneId} options={allocation.zones.map(item => ({ code: item.zone.id, label: zoneLabel(item.number) }))}
        onChange={field => modify(next => { next.hvacZoneId = field; next.zoneHeatingSharePercent = { state: 'unanswered' }; next.zoneCoolingSharePercent = { state: 'unanswered' } })} />}
      {parts.map(part => {
        const name = part === 'heating' ? 'Heating' : 'Cooling'
        if (!zone) {
          const key = part === 'heating' ? 'heatingLoadPercent' : 'coolingLoadPercent'
          return <MeasureEntry key={part} label={`${name} load served`} unitLabel="%" scalar max={100} presets={[25, 50, 75, 100]} value={record[key]} onInvalid={check(`${part}-load`)} onChange={field => modify(next => { next[key] = field })} />
        }
        const key = part === 'heating' ? 'zoneHeatingSharePercent' : 'zoneCoolingSharePercent', served = equipmentLoad(draft, allocation, record, part), load = zone[part]
        const text = served.percent === null ? `Enter this system's share of the zone's ${part} load.` : `Serves ${percentText(served.percent)} of the home's ${part} load.`
        return shared.includes(part) ? <MeasureEntry key={part} label={`Share of zone ${part} load`} unitLabel="%" scalar max={100} presets={[25, 50, 75, 100]} value={record[key]} note={text}
          onInvalid={check(`${part}-share`)} onChange={field => modify(next => { next[key] = field })} />
          : <p key={part} className="audit-entry-note"><b>{name}</b><br />{load.effective === null ? 'Not yet allocated. ' : ''}{text}</p>
      })}
    </EntryGroup>
  </MoreDetails>
}

/** Granular details, saved together. Each value stays with the unit it was read from. */
function EquipmentDetails({ record, snapshot, onSave, onClose }: {
  record: HvacSystem; snapshot: AtticSnapshot; onSave: (record: HvacSystem, plan: Improvement | null) => void; onClose: () => void
}) {
  const dialog = useEditingDialog()
  const [item, setItem] = useState(() => structuredClone(record))
  const [plan, setPlan] = useState<Improvement | null>(() => structuredClone(snapshot.draft?.improvements.find(entry => valueOf(entry.targetEntityId) === record.id) ?? null))
  const [invalid, setInvalid] = useState<Record<string, boolean>>({})
  const check = (key: string) => (bad: boolean) => setInvalid(previous => Boolean(previous[key]) === bad ? previous : { ...previous, [key]: bad })
  const change = (mutate: (next: HvacSystem) => void) => setItem(previous => { const next = structuredClone(previous); mutate(next); return next })
  const changePlan = (mutate: (next: Improvement) => void) => setPlan(previous => {
    const next = structuredClone(previous ?? improvementSchema.create())
    if (!previous) next.targetEntityId = answered(record.id)
    mutate(next); return next
  })
  const separate = hasSeparateComponents(item), hasHeating = heats(item), hasCooling = cools(item)
  const identity = (part: Part) => <>
    {(Object.keys(identityKeys) as (keyof typeof identityKeys)[]).map(key => <TextEntry key={key} label={identityKeys[key]} value={equipmentIdentity(item, part)[key]}
      onChange={field => change(next => { equipmentIdentity(next, part)[key] = field })} />)}
    <InstallationYear value={equipmentIdentity(item, part).modelYear} invalid={check(`${part}-year`)} change={field => change(next => { equipmentIdentity(next, part).modelYear = field })} /></>
  const leftovers = separate ? (['manufacturer', 'model', 'serialNumber', 'modelYear', 'approximateAgeYears'] as const).flatMap(key => {
    const value = valueOf<string | number>(item.identity[key])
    return value === undefined || (['heating', 'cooling'] as const).some(part => valueOf<string | number>(item[part].identity[key]) === value) ? [] : [String(value)]
  }) : []
  const input = <MeasureEntry label="Input capacity" unit={valueOf(item.heating.inputCapacity)?.unit ?? 'btu_per_hour'} unitLabel={valueOf(item.heating.inputCapacity)?.unit === 'tons' ? 'tons' : 'Btu/h'} value={item.heating.inputCapacity}
    onInvalid={check('input')} onChange={field => change(next => { next.heating.inputCapacity = field })} note="From the nameplate. Output capacity is entered on the equipment card." />
  const proposed = plan?.proposedEquipment
  return <dialog ref={dialog} className="audit-attic-modal audit-design-modal audit-details-modal" aria-labelledby="audit-equipment-details-title" onCancel={event => { if (event.target === event.currentTarget) onClose() }}>
    <header className="audit-attic-modal-header"><ModalHeading id="audit-equipment-details-title" icon="hvac-dhw" title="More details" subtitle={equipmentTitle(record)} />
      <button type="button" className="audit-attic-modal-close" aria-label="Close without saving" onClick={onClose}><Icon name="close" /></button></header>
    <div className="audit-details-body">
      {separate || !hasCooling ? hasHeating && <EntryGroup title="Heating unit">{identity('heating')}{isCombustion(item) && input}</EntryGroup> : <EntryGroup title={hasHeating ? 'Heating and cooling unit' : 'Cooling unit'}>{identity(hasHeating ? 'heating' : 'cooling')}{hasHeating && isCombustion(item) && input}</EntryGroup>}
      {separate && hasCooling && <EntryGroup title="Cooling unit">{identity('cooling')}</EntryGroup>}
      {leftovers.length > 0 && <p className="audit-entry-note">Saved with this system before heating and cooling were separated: {leftovers.join(' · ')}. Enter these under the unit they belong to.</p>}
      <EntryGroup title={separate ? 'Shared by heating and cooling' : 'Size and condition'}>
        <ChoiceEntry label="Condition" options={catalogs.equipmentConditions} value={item.condition} onChange={field => change(next => { next.condition = field })} />
        {isDucted(item) && <MeasureEntry label="Filter width" unit={valueOf(item.filterWidth)?.unit ?? 'in'} presets={valueOf(item.filterWidth)?.unit === 'ft' ? undefined : [1, 2, 4, 5]} value={item.filterWidth} onInvalid={check('filter')} onChange={field => change(next => { next.filterWidth = field })} />}
        {(['height', 'width', 'depth'] as const).map(key => <MeasureEntry key={key} label={`Equipment ${key}`} unit={valueOf(item.dimensions[key])?.unit ?? 'in'} value={item.dimensions[key]} onInvalid={check(key)} onChange={field => change(next => { next.dimensions[key] = field })} />)}
        {(!valueOf(item.hvacZoneId) || item.zoneArea.state !== 'unanswered') && <MeasureEntry label="Area served" unit="sq_ft" unitLabel="ft²" value={item.zoneArea} onInvalid={check('zone-area')} onChange={field => change(next => { next.zoneArea = field })} />}
        <TextEntry label="Equipment notes" multiline value={item.notes} onChange={field => change(next => { next.notes = field })} />
      </EntryGroup>
      <MoreDetails label="Proposed replacement" open={Boolean(proposed)}>
        {proposed ? <EntryGroup note="Kept separate from the existing equipment. No equipment or savings are recommended automatically.">
          <TextEntry label="Proposed equipment type" value={proposed.typeDescription} onChange={field => changePlan(next => { if (next.proposedEquipment) next.proposedEquipment.typeDescription = field })} />
          {(Object.keys(identityKeys) as (keyof typeof identityKeys)[]).map(key => <TextEntry key={key} label={`Proposed ${identityKeys[key].toLowerCase()}`} value={proposed.identity[key]}
            onChange={field => changePlan(next => { if (next.proposedEquipment) next.proposedEquipment.identity[key] = field })} />)}
          <button type="button" className="audit-attic-link" onClick={() => setPlan(null)}>Remove replacement plan</button></EntryGroup>
          : <button type="button" className="audit-attic-add" onClick={() => changePlan(next => { const sample = hvacSchema.create(); next.proposedEquipment = { typeDescription: { state: 'unanswered' }, identity: sample.identity, dimensions: sample.dimensions } })}><Icon name="plus" />Add proposed equipment</button>}
      </MoreDetails>
    </div>
    <footer className="audit-attic-modal-footer"><button type="button" className="audit-button audit-button-secondary" onClick={onClose}>Cancel</button>
      <button type="button" className="audit-button" disabled={Object.values(invalid).some(Boolean)} onClick={() => onSave(item, plan)}><Icon name="check" />Save details</button></footer>
  </dialog>
}
