import { useEffect, useRef, useState } from 'react'
import { answered, valueOf } from '../../domain/audit/fields'
import type { AuditJob, DistributionSystem, HvacSystem, HvacZone } from '../../domain/audit/model'
import { coolingApplies, heatingApplies } from '../../domain/validation/applicability'
import { equipmentLoad, zoneLabel, zoneSystems, type ZoneAllocation, type ZoneLoad, type ZoneSummary } from '../../domain/hvac/zones'
import { catalogs } from '../../domain/options/catalogs'
import { RecordRequirement } from '../DesignSystem'
import { Icon } from '../Icon'
import { IllustratedChoice } from '../fields/IllustratedChoice'
import { QuickMeasure } from '../fields/QuickMeasure'
import { equipmentIllustration } from '../illustrations'
import type { Project } from '../../types'
import { exact, fuelsForHeating, isCombustion, isHeatPump } from './mechanicalModel'
import { ZoneModelFigure } from './ZoneModelFigure'
import { ageText, areaText, capacityText, distributionRecordPath, distributionSummary, distributionTitle, efficiencyText,
  equipmentSummary, equipmentTitle, hvacRecordPath, percentText, primaryMode } from './mechanicalPresentation'

const quickTypes = [
  { code: 'furnace', mode: 'heating', label: 'Furnace' }, { code: 'boiler', mode: 'heating', label: 'Boiler' },
  { code: 'central_heat_pump', mode: 'heating', label: 'Heat pump' }, { code: 'ductless_heat_pump', mode: 'heating', label: 'Ductless' },
  { code: 'central_ac', mode: 'cooling', label: 'Central AC' }, { code: 'room_ac', mode: 'cooling', label: 'Room AC' },
] as const

export interface ZoneActions {
  addZone: () => void
  editZone: (zone: HvacZone) => void
  mapZone: (zoneId: string | null) => void
  addSystem: (zoneId: string | null, mode: 'heating' | 'cooling', type?: EquipmentType) => void
  quickEdit: (systemId: string, mutate: (system: HvacSystem) => void) => void
  editSystem: (system: HvacSystem) => void
  assignSystem: (systemId: string, zoneId: string | null) => void
  addDistribution: (systemIds: string[]) => void
  editDistribution: (distribution: DistributionSystem) => void
  shareDistribution: (distributionId: string, systemId: string) => void
  deleteZone: (zoneId: string) => void
  deleteSystem: (systemId: string) => void
}
type EquipmentType = NonNullable<ReturnType<typeof valueOf<typeof catalogs.equipmentTypes[number]['code']>>>
type Props = { project?: Project; job: AuditJob; allocation: ZoneAllocation; actions: ZoneActions; busy: boolean; canMap: boolean }


function loadText(load: ZoneLoad) {
  if (load.service === 'not_served' && load.manual === null) return 'Not served'
  if (load.effective === null) return 'Not allocated'
  return `${percentText(load.effective)}${load.manual === null ? ' est.' : ''}`
}
function ZoneSwatch({ summary }: { summary: Pick<ZoneSummary, 'color' | 'dashed' | 'number'> }) {
  return <span className="audit-zone-swatch" data-dashed={summary.dashed} style={{ '--zone-color': summary.color } as React.CSSProperties}
    aria-hidden="true">{summary.number}</span>
}
function functionGroup(system: HvacSystem) {
  const heating = heatingApplies(system) !== 'inapplicable'
  const cooling = coolingApplies(system) !== 'inapplicable'
  return heating && cooling ? 'both' : heating ? 'heating' : 'cooling'
}
const groups = [
  { id: 'heating', title: 'Heating equipment' },
  { id: 'cooling', title: 'Cooling equipment' },
  { id: 'both', title: 'Heating & cooling equipment' },
] as const

function DeleteControl({ label, warning, busy, onDelete }: {
  label: string; warning: string; busy: boolean; onDelete: () => void
}) {
  const [confirm, setConfirm] = useState(false)
  return <div className="audit-zone-delete-row">
    {confirm ? <>
      <span>{warning}</span>
      <button type="button" className="audit-attic-link" disabled={busy} onClick={() => setConfirm(false)}>Keep</button>
      <button type="button" className="audit-zone-delete" disabled={busy} onClick={onDelete}>Confirm delete</button>
    </> : <button type="button" className="audit-zone-delete" disabled={busy} onClick={() => setConfirm(true)}>
      {label}</button>}
  </div>
}
// The rating auditors read first for this equipment; every other rating stays in the full editor.
function primaryRating(system: HvacSystem) {
  if (functionGroup(system) === 'cooling') return { label: 'Efficiency', suffix: 'SEER2', field: system.cooling.seer2,
    set: (item: HvacSystem, value: number | null) => { item.cooling.seer2 = (value === null ? { state: 'unanswered' } : exact(value, 'btu_per_wh')) as typeof item.cooling.seer2 } }
  if (isHeatPump(system)) return { label: 'Efficiency', suffix: 'HSPF2', field: system.heating.hspf2,
    set: (item: HvacSystem, value: number | null) => { item.heating.hspf2 = (value === null ? { state: 'unanswered' } : exact(value, 'btu_per_wh')) as typeof item.heating.hspf2 } }
  return isCombustion(system) || system.heating.afue.state !== 'unanswered' ? { label: 'Efficiency', suffix: '% AFUE', max: 100, field: system.heating.afue,
    set: (item: HvacSystem, value: number | null) => { item.heating.afue = (value === null ? { state: 'unanswered' } : exact(value, 'percent')) as typeof item.heating.afue } } : null
}
function EquipmentPicture({ system }: { system: HvacSystem }) {
  const image = equipmentIllustration(valueOf(system.type))
  return <span className="audit-record-picture">{image ? <img src={image} alt="" /> : <Icon name="hvac-dhw" />}</span>
}
function SystemRow({ system, job, allocation, actions, busy, zoneDistributions, startOpen }: {
  system: HvacSystem; job: AuditJob; allocation: ZoneAllocation; actions: ZoneActions; busy: boolean
  zoneDistributions: DistributionSystem[]; startOpen: boolean
}) {
  const [open, setOpen] = useState(startOpen)
  const rating = primaryRating(system)
  const heats = functionGroup(system) !== 'cooling'
  const mode = primaryMode(system)
  const own = job.distributionSystems.filter(item => system.distributionIds.includes(item.id) &&
    job.hvacSystems.filter(other => other.distributionIds.includes(item.id)).length === 1)
  const shareable = zoneDistributions.filter(item => !system.distributionIds.includes(item.id))
  const loads = (['heating', 'cooling'] as const).flatMap(part => {
    const load = equipmentLoad(job, allocation, system, part)
    return (part === 'heating' ? heatingApplies(system) : coolingApplies(system)) === 'inapplicable' ? []
      : [`${part === 'heating' ? 'Heat' : 'Cool'} ${load.percent === null ? '—' : percentText(load.percent)}`]
  })
  const details = [
    ['Location', catalogs.mechanicalLocations.find(item => item.code === valueOf(system.equipmentLocation))?.label],
    ['Age', ageText(system, mode)],
    ...(functionGroup(system) !== 'cooling' ? [['Heating capacity', capacityText(system.heating.outputCapacity)],
      ['Heating efficiency', efficiencyText(system, 'heating')]] : []),
    ...(functionGroup(system) !== 'heating' ? [['Cooling capacity', capacityText(system.cooling.capacity)],
      ['Cooling efficiency', efficiencyText(system, 'cooling')]] : []),
    ['Home load served', loads.some(text => !text.endsWith('—')) ? loads.join(' · ') : undefined],
  ].filter((entry): entry is [string, string] => Boolean(entry[1]))
  const id = `audit-zone-system-${system.id}`
  return <div className="audit-zone-system">
    <button type="button" className="audit-zone-system-toggle" aria-expanded={open} aria-controls={id}
      onClick={() => setOpen(value => !value)}>
      <EquipmentPicture system={system} />
      <span className="audit-zone-system-text"><strong>{equipmentTitle(system)} <RecordRequirement path={hvacRecordPath(system.id)} /></strong>
        <span>{equipmentSummary(system, mode) || 'Details not entered'}</span></span>
      <span className="audit-zone-chips">{loads.map(text => <span key={text}>{text}</span>)}</span>
      <span className="audit-zone-chevron" aria-hidden="true"><Icon name="next" /></span>
    </button>
    {open && <div className="audit-zone-system-body" id={id}>
      {(heats || rating) && <div className="audit-zone-quick">
        {heats && <label className="audit-quick-measure"><span className="audit-info-label">Fuel</span>
          <select disabled={busy} value={valueOf(system.heating.fuel) ?? ''} onChange={event => {
            const code = fuelsForHeating(valueOf(system.type)).find(item => item.code === event.target.value)?.code
            actions.quickEdit(system.id, item => { item.heating.fuel = code ? answered(code) : { state: 'unanswered' } })
          }}><option value="">{system.heating.fuel.state === 'answered' || system.heating.fuel.state === 'unanswered' ? 'Choose…' : system.heating.fuel.state.replaceAll('_', ' ')}</option>
            {fuelsForHeating(valueOf(system.type)).map(item => <option key={item.code} value={item.code}>{item.label}</option>)}</select></label>}
        {rating && <QuickMeasure label={rating.label} suffix={rating.suffix} value={rating.field} max={rating.max} disabled={busy}
          onCommit={value => actions.quickEdit(system.id, item => rating.set(item, value))} />}
      </div>}
      {details.length > 0 && <dl className="audit-zone-details">{details.map(([term, text]) =>
        <div key={term}><dt>{term}</dt><dd>{text}</dd></div>)}</dl>}
      <div className="audit-zone-distribution-list">
        <h5>Distribution</h5>
        {own.map(item => <DistributionRow key={item.id} item={item} actions={actions} />)}
        {!own.length && !system.distributionIds.length && <small className="audit-attic-muted">No distribution linked.</small>}
        {system.distributionIds.length > own.length && <small className="audit-attic-muted">Shares {job.distributionSystems
          .filter(item => system.distributionIds.includes(item.id) && !own.includes(item)).map(distributionTitle).join(', ')
          } (see Shared distribution).</small>}
      </div>
      <div className="audit-zone-actions">
        <button type="button" className="audit-button audit-button-secondary" disabled={busy}
          onClick={() => actions.editSystem(system)}>Edit equipment</button>
        <button type="button" className="audit-attic-add" disabled={busy}
          onClick={() => actions.addDistribution([system.id])}><Icon name="plus" />Add distribution</button>
        {shareable.length > 0 && <label className="audit-zone-share">Share distribution
          <select value="" disabled={busy} onChange={event => {
            if (event.target.value) actions.shareDistribution(event.target.value, system.id)
          }}>
            <option value="">Choose…</option>
            {shareable.map(item => <option key={item.id} value={item.id}>{distributionTitle(item)} — {
              job.hvacSystems.filter(other => other.distributionIds.includes(item.id)).map(equipmentTitle).join(', ') || 'unlinked'}</option>)}
          </select></label>}
      </div>
      <DeleteControl label="Delete" busy={busy} onDelete={() => actions.deleteSystem(system.id)}
        warning={own.length ? `Delete this equipment and its ${own.length === 1 ? 'distribution' : 'distribution systems'}?`
          : 'Delete this equipment?'} />
    </div>}
  </div>
}
function DistributionRow({ item, actions, serves }: { item: DistributionSystem; actions: ZoneActions; serves?: string }) {
  return <button type="button" className="audit-zone-distribution" onClick={() => actions.editDistribution(item)}>
    <Icon name="layout" />
    <span><strong>{distributionTitle(item)} <RecordRequirement path={distributionRecordPath(item.id)} /></strong>
      <span>{[serves, distributionSummary(item)].filter(Boolean).join(' · ') || 'Details not entered'}</span></span>
  </button>
}

function ZoneCard({ summary, job, allocation, actions, busy, canMap, open, toggle }: {
  summary: ZoneSummary; job: AuditJob; allocation: ZoneAllocation; actions: ZoneActions; busy: boolean; canMap: boolean
  open: boolean; toggle: () => void
}) {
  const systems = zoneSystems(job, summary.zone.id)
  const systemIds = new Set(systems.map(system => system.id))
  const linked = job.distributionSystems.filter(item => job.hvacSystems.some(system =>
    systemIds.has(system.id) && system.distributionIds.includes(item.id)))
  const shared = linked.filter(item => job.hvacSystems.filter(system => system.distributionIds.includes(item.id)).length > 1)
  const issues = allocation.issues.filter(issue => issue.zoneId === summary.zone.id)
  const levelNames = allocation.layout.floors.filter(floor => summary.spaces.some(space => space.floorId === floor.id))
    .map(floor => floor.name.toLowerCase().replace(/^./, letter => letter.toUpperCase())).join(' + ')
  const label = zoneLabel(summary.number)
  const id = `audit-zone-${summary.zone.id}`
  return <article className="audit-zone-card" data-open={open} style={{ '--zone-color': summary.color } as React.CSSProperties}
    data-dashed={summary.dashed} aria-label={label}>
    <button type="button" className="audit-zone-header" aria-expanded={open} aria-controls={id} onClick={toggle}>
      <ZoneSwatch summary={summary} />
      <span className="audit-zone-heading">
        <strong>{label}</strong>
        <span>{summary.spaces.length ? [levelNames, areaText(summary.areaFt2)].filter(Boolean).join(' · ') : 'No mapped spaces'}</span>
        <span className="audit-zone-equipment">{systems.length ? systems.map(equipmentTitle).join(' · ') : 'No equipment assigned'}</span>
      </span>
      <span className="audit-zone-chips">
        <span data-mode="heating">Heat {loadText(summary.heating)}</span>
        <span data-mode="cooling">Cool {loadText(summary.cooling)}</span>
        {issues.length > 0 && <span className="audit-zone-flag" title={issues.map(issue => issue.message).join('\n')}>
          <Icon name="attention" />{issues.length}</span>}
      </span>
      <span className="audit-zone-chevron" aria-hidden="true"><Icon name="next" /></span>
    </button>
    {open && <div className="audit-zone-body" id={id}>
      <section className="audit-zone-section" aria-label={`${label} information`}>
        <dl className="audit-zone-details">
          <div><dt>Conditioned area</dt><dd>{summary.spaces.length ? `${areaText(summary.areaFt2)} from Home Layout`
            : allocation.mapped ? 'No spaces assigned' : 'Home Layout not mapped'}</dd></div>
          <div><dt>Heating load served</dt><dd>{loadText(summary.heating)}{summary.heating.manual !== null &&
            summary.heating.estimate !== null ? ` (estimate ${percentText(summary.heating.estimate)})` : ''}</dd></div>
          <div><dt>Cooling load served</dt><dd>{loadText(summary.cooling)}{summary.cooling.manual !== null &&
            summary.cooling.estimate !== null ? ` (estimate ${percentText(summary.cooling.estimate)})` : ''}</dd></div>
        </dl>
        {issues.length > 0 && <ul className="audit-zone-issues">{issues.map(issue =>
          <li key={issue.message} data-severity={issue.severity}><Icon name="attention" />{issue.message}</li>)}</ul>}
        <div className="audit-zone-actions">
          <button type="button" className="audit-button audit-button-secondary" disabled={busy}
            onClick={() => actions.editZone(summary.zone)}>Load allocation & notes</button>
          {canMap && <button type="button" className="audit-button audit-button-secondary" disabled={busy}
            onClick={() => actions.mapZone(summary.zone.id)}><Icon name="layout" />Assign spaces in Home Layout</button>}
        </div>
      </section>
      {groups.map(group => {
        const members = systems.filter(system => functionGroup(system) === group.id)
        return members.length > 0 && <section key={group.id} className="audit-zone-section" aria-label={`${label} ${group.title}`}>
          <h4>{group.title}</h4>
          {members.map(system => <SystemRow key={system.id} system={system} job={job} allocation={allocation}
            actions={actions} busy={busy} zoneDistributions={linked} startOpen={systems.length === 1} />)}
        </section>
      })}
      {shared.length > 0 && <section className="audit-zone-section" aria-label={`${label} shared distribution`}>
        <h4>Shared distribution</h4>
        {shared.map(item => <DistributionRow key={item.id} item={item} actions={actions}
          serves={`Serves ${job.hvacSystems.filter(system => system.distributionIds.includes(item.id)).map(system => {
            const other = valueOf(system.hvacZoneId)
            const number = other && other !== summary.zone.id ? allocation.zones.find(zone => zone.zone.id === other)?.number : null
            return `${equipmentTitle(system)}${number ? ` (${zoneLabel(number)})` : ''}`
          }).join(', ')}`} />)}
      </section>}
      <AddEquipment zoneId={summary.zone.id} actions={actions} busy={busy} pictures={!systems.length} />
      <DeleteControl label="Delete Zone" busy={busy} onDelete={() => actions.deleteZone(summary.zone.id)}
        warning={`Delete ${label}?${systems.length ? ` Its equipment moves to Not assigned.` : ''}${
          allocation.zones.length > summary.number ? ' Later zones renumber.' : ''}`} />
    </div>}
  </article>
}

function AddEquipment({ zoneId, actions, busy, pictures }: { zoneId: string | null; actions: ZoneActions; busy: boolean; pictures: boolean }) {
  return <section className="audit-zone-section audit-zone-add" aria-label="Add equipment">
    {pictures && <><h4>Equipment type</h4>
      <IllustratedChoice label="Add equipment by type" size="equipment" value={undefined} onChange={code => {
        const type = quickTypes.find(item => item.code === code)
        if (type && !busy) actions.addSystem(zoneId, type.mode, type.code)
      }} options={quickTypes.map(item => ({ code: item.code, label: item.label, image: equipmentIllustration(item.code) }))} /></>}
    <div>
      <button type="button" className="audit-attic-add" disabled={busy} onClick={() => actions.addSystem(zoneId, 'heating')}>
        <Icon name="plus" />Heating equipment</button>
      <button type="button" className="audit-attic-add" disabled={busy} onClick={() => actions.addSystem(zoneId, 'cooling')}>
        <Icon name="plus" />Cooling equipment</button>
    </div>
  </section>
}

export function ZonesWorkspace({ job, allocation, actions, busy, canMap, project }: Props) {
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(() =>
    new Set(job.hvacZones.length ? [job.hvacZones[0].id] : []))
  const known = useRef(new Set(job.hvacZones.map(zone => zone.id)))
  useEffect(() => {
    const added = job.hvacZones.filter(zone => !known.current.has(zone.id)).map(zone => zone.id)
    known.current = new Set(job.hvacZones.map(zone => zone.id))
    if (added.length) setExpanded(previous => new Set([...previous, ...added]))
  }, [job.hvacZones])
  const [focused, setFocused] = useState<string | null>(null)
  const unzoned = job.hvacSystems.filter(system => !valueOf(system.hvacZoneId))
  const orphaned = job.distributionSystems.filter(item => !job.hvacSystems.some(system => system.distributionIds.includes(item.id)))
  const general = allocation.issues.filter(issue => issue.zoneId === null)
  const toggle = (id: string) => setExpanded(previous => {
    const next = new Set(previous)
    if (!next.delete(id)) next.add(id)
    return next
  })
  return <>
    {/* Review findings open records by clicking button[data-review-record]; zone cards may be collapsed. */}
    <div className="audit-zone-review-targets" hidden>
      {job.hvacSystems.map(system => <button key={system.id} type="button" tabIndex={-1}
        data-review-record={hvacRecordPath(system.id)} onClick={() => actions.editSystem(system)} />)}
      {job.distributionSystems.map(item => <button key={item.id} type="button" tabIndex={-1}
        data-review-record={distributionRecordPath(item.id)} onClick={() => actions.editDistribution(item)} />)}
    </div>
    <div className="audit-zone-board" data-figure={Boolean(project && allocation.mapped)}>
    <div className="audit-zone-visual">
      {project && allocation.mapped && <ZoneModelFigure allocation={allocation} project={project} selected={focused}
        onSelect={id => { setFocused(current => current === id ? null : id); setExpanded(new Set([id])) }} />}
      <div className="audit-zone-overview">
        <span>{allocation.mapped ? `${areaText(allocation.layout.totalAreaFt2)} conditioned · ${areaText(allocation.assignedAreaFt2)} zoned`
          : 'Home Layout conditioned spaces not mapped'}</span>
        {job.hvacZones.length > 0 && <>
          <span data-status={allocation.heating.status}>Heating {allocation.heating.status === 'none' ? 'not allocated' : percentText(allocation.heating.allocated)}</span>
          <span data-status={allocation.cooling.status}>Cooling {allocation.cooling.status === 'none' ? 'not allocated' : percentText(allocation.cooling.allocated)}</span>
        </>}
      </div>
      {canMap && <button type="button" className="audit-button audit-button-secondary" disabled={busy}
        onClick={() => actions.mapZone(null)}><Icon name="map" />Map zones</button>}
      {general.length > 0 && <ul className="audit-zone-issues">{general.map(issue =>
        <li key={issue.message} data-severity={issue.severity}><Icon name="attention" />{issue.message}</li>)}</ul>}
    </div>
    <div className="audit-zone-list">
      {allocation.zones.map(summary => <ZoneCard key={summary.zone.id} summary={summary} job={job} allocation={allocation}
        actions={actions} busy={busy} canMap={canMap} open={expanded.has(summary.zone.id)} toggle={() => toggle(summary.zone.id)} />)}
      {!job.hvacZones.length && <div className="audit-zone-empty">
        <p><strong>No zones yet.</strong> Add a zone here, or define zones in Home Layout by selecting the conditioned
          spaces each system serves. Zones are numbered automatically and shared with Home Layout.</p>
      </div>}
      {(unzoned.length > 0 || orphaned.length > 0) && <article className="audit-zone-card audit-zone-unassigned" data-open="true"
        aria-label="Equipment not assigned to a zone">
        <div className="audit-zone-header" role="presentation">
          <span className="audit-zone-swatch" aria-hidden="true">?</span>
          <span className="audit-zone-heading"><strong>Not assigned to a zone</strong>
            <span>Equipment and distribution recorded before zones, or not yet assigned. Nothing here is lost.</span></span>
        </div>
        <div className="audit-zone-body">
          {unzoned.map(system => <div key={system.id} className="audit-zone-unzoned">
            <button type="button" className="audit-zone-distribution" onClick={() => actions.editSystem(system)}>
              <EquipmentPicture system={system} />
              <span><strong>{equipmentTitle(system)} <RecordRequirement path={hvacRecordPath(system.id)} /></strong>
                <span>{equipmentSummary(system, primaryMode(system)) || 'Details not entered'}</span></span>
            </button>
            {job.hvacZones.length > 0 && <label className="audit-zone-share">Assign to
              <select value="" disabled={busy} onChange={event => {
                if (event.target.value) actions.assignSystem(system.id, event.target.value)
              }}>
                <option value="">Choose zone…</option>
                {allocation.zones.map(zone => <option key={zone.zone.id} value={zone.zone.id}>{zoneLabel(zone.number)}</option>)}
              </select></label>}
          </div>)}
          {orphaned.length > 0 && <h4>Distribution without equipment</h4>}
          {orphaned.map(item => <DistributionRow key={item.id} item={item} actions={actions} />)}
          {!job.hvacZones.length && <AddEquipment zoneId={null} actions={actions} busy={busy} pictures={false} />}
        </div>
      </article>}
    </div>
    </div>
  </>
}
