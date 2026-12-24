import { useEffect, useRef, useState } from 'react'
import { answered, valueOf } from '../../domain/audit/fields'
import type { AuditJob, DistributionSystem, HvacSystem, HvacZone } from '../../domain/audit/model'
import { zoneLabel, zoneSystems, type ZoneAllocation, type ZoneLoad, type ZoneSummary } from '../../domain/hvac/zones'
import { RecordRequirement } from '../DesignSystem'
import { Icon } from '../Icon'
import { IllustratedChoice } from '../fields/IllustratedChoice'
import { equipmentIllustration } from '../illustrations'
import type { Project } from '../../types'
import { setEquipmentType } from '../../domain/hvac/equipment'
import type { AtticSession, AtticSnapshot } from '../envelope/AtticSession'
import { useRecordCards } from '../useRecordEditor'
import { EquipmentCard } from './EquipmentCard'
import { newHvac } from './mechanicalModel'
import { ZoneModelFigure } from './ZoneModelFigure'
import { areaText, distributionRecordPath, distributionSummary, distributionTitle, equipmentTitle, hvacRecordPath, percentText } from './mechanicalPresentation'

const quickTypes = [
  { code: 'furnace', mode: 'heating', label: 'Furnace' }, { code: 'boiler', mode: 'heating', label: 'Boiler' },
  { code: 'central_heat_pump', mode: 'heating', label: 'Heat pump' }, { code: 'ductless_heat_pump', mode: 'heating', label: 'Ductless' },
  { code: 'furnace_ac', mode: 'heating', label: 'Furnace + AC' }, { code: 'central_ac', mode: 'cooling', label: 'Central AC' }, { code: 'room_ac', mode: 'cooling', label: 'Room AC' },
] as const

export interface ZoneActions {
  addZone: () => void
  editZone: (zone: HvacZone) => void
  mapZone: (zoneId: string | null) => void
  assignSystem: (systemId: string, zoneId: string | null) => void
  addDistribution: (systemIds: string[]) => void
  editDistribution: (distribution: DistributionSystem) => void
  shareDistribution: (distributionId: string, systemId: string) => void
  deleteZone: (zoneId: string) => void
}
type Props = { project?: Project; session: AtticSession; snapshot: AtticSnapshot; job: AuditJob; allocation: ZoneAllocation; actions: ZoneActions; busy: boolean; canMap: boolean }


function loadText(load: ZoneLoad) {
  if (load.service === 'not_served' && load.manual === null) return 'Not served'
  if (load.effective === null) return 'Not allocated'
  return `${percentText(load.effective)}${load.manual === null ? ' est.' : ''}`
}
function ZoneSwatch({ summary }: { summary: Pick<ZoneSummary, 'color' | 'dashed' | 'number'> }) {
  return <span className="audit-zone-swatch" data-dashed={summary.dashed} style={{ '--zone-color': summary.color } as React.CSSProperties}
    aria-hidden="true">{summary.number}</span>
}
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
interface EquipmentCards { openId: string | null; fresh: { record: HvacSystem; context: string | null } | null; open: (id: string | null) => void; add: (record: HvacSystem, zoneId: string | null) => void; close: () => void }
// Air or hydronic distribution linked to one piece of equipment, shown inside its card.
function SystemDistribution({ system, job, actions, busy, zoneDistributions }: {
  system: HvacSystem; job: AuditJob; actions: ZoneActions; busy: boolean; zoneDistributions: DistributionSystem[]
}) {
  const own = job.distributionSystems.filter(item => system.distributionIds.includes(item.id) &&
    job.hvacSystems.filter(other => other.distributionIds.includes(item.id)).length === 1)
  const shareable = zoneDistributions.filter(item => !system.distributionIds.includes(item.id))
  return <section className="audit-zone-distribution-list" aria-label="Distribution">
    <h4>Distribution</h4>
    {own.map(item => <DistributionRow key={item.id} item={item} actions={actions} />)}
    {!own.length && !system.distributionIds.length && <small className="audit-attic-muted">No distribution linked.</small>}
    {system.distributionIds.length > own.length && <small className="audit-attic-muted">Shares {job.distributionSystems
      .filter(item => system.distributionIds.includes(item.id) && !own.includes(item)).map(distributionTitle).join(', ')} (see Shared distribution).</small>}
    <div className="audit-zone-actions">
      <button type="button" className="audit-attic-add" disabled={busy} onClick={() => actions.addDistribution([system.id])}><Icon name="plus" />Add distribution</button>
      {shareable.length > 0 && <label className="audit-zone-share">Share distribution
        <select value="" disabled={busy} onChange={event => { if (event.target.value) actions.shareDistribution(event.target.value, system.id) }}>
          <option value="">Choose…</option>
          {shareable.map(item => <option key={item.id} value={item.id}>{distributionTitle(item)} — {
            job.hvacSystems.filter(other => other.distributionIds.includes(item.id)).map(equipmentTitle).join(', ') || 'unlinked'}</option>)}
        </select></label>}
    </div>
  </section>
}
function DistributionRow({ item, actions, serves }: { item: DistributionSystem; actions: ZoneActions; serves?: string }) {
  return <button type="button" className="audit-zone-distribution" onClick={() => actions.editDistribution(item)}>
    <Icon name="layout" />
    <span><strong>{distributionTitle(item)} <RecordRequirement path={distributionRecordPath(item.id)} /></strong>
      <span>{[serves, distributionSummary(item)].filter(Boolean).join(' · ') || 'Details not entered'}</span></span>
  </button>
}

function ZoneCard({ summary, job, allocation, actions, busy, canMap, open, toggle, cards, session, snapshot }: {
  cards: EquipmentCards; session: AtticSession; snapshot: AtticSnapshot
  summary: ZoneSummary; job: AuditJob; allocation: ZoneAllocation; actions: ZoneActions; busy: boolean; canMap: boolean
  open: boolean; toggle: () => void
}) {
  const systems = zoneSystems(job, summary.zone.id)
  const fresh = cards.fresh?.context === summary.zone.id ? cards.fresh.record : null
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
      <section className="audit-zone-section" aria-label={`${label} equipment`}>
        <h4>Equipment</h4>
        <AddEquipment zoneId={summary.zone.id} cards={cards} busy={busy} pictures={!systems.length && !fresh} />
        <div className="audit-record-stack">{[...(fresh ? [fresh] : []), ...systems.filter(system => system.id !== fresh?.id)].map(system =>
          <EquipmentCard key={system.id} system={system} isNew={system.id === fresh?.id} open={cards.openId === system.id} session={session} snapshot={snapshot}
            onOpen={() => cards.open(system.id)} onClose={cards.close}
            distribution={<SystemDistribution system={system} job={job} actions={actions} busy={busy} zoneDistributions={linked} />} />)}</div>
      </section>
      {shared.length > 0 && <section className="audit-zone-section" aria-label={`${label} shared distribution`}>
        <h4>Shared distribution</h4>
        {shared.map(item => <DistributionRow key={item.id} item={item} actions={actions}
          serves={`Serves ${job.hvacSystems.filter(system => system.distributionIds.includes(item.id)).map(system => {
            const other = valueOf(system.hvacZoneId)
            const number = other && other !== summary.zone.id ? allocation.zones.find(zone => zone.zone.id === other)?.number : null
            return `${equipmentTitle(system)}${number ? ` (${zoneLabel(number)})` : ''}`
          }).join(', ')}`} />)}
      </section>}
      <DeleteControl label="Delete Zone" busy={busy} onDelete={() => actions.deleteZone(summary.zone.id)}
        warning={`Delete ${label}?${systems.length ? ` Its equipment moves to Not assigned.` : ''}${
          allocation.zones.length > summary.number ? ' Later zones renumber.' : ''}`} />
    </div>}
  </article>
}

function AddEquipment({ zoneId, cards, busy, pictures }: { zoneId: string | null; cards: EquipmentCards; busy: boolean; pictures: boolean }) {
  // The new card opens here straight away. It joins the zone with its first entry.
  const add = (mode: 'heating' | 'cooling', type?: string) => {
    const record = newHvac(mode)
    if (type) setEquipmentType(record, type)
    if (zoneId) record.hvacZoneId = answered(zoneId)
    cards.add(record, zoneId)
  }
  return <div className="audit-zone-add">
    {pictures && <IllustratedChoice label="Add equipment by type" size="equipment" value={undefined} onChange={code => {
      const type = quickTypes.find(item => item.code === code)
      if (type && !busy) add(type.mode, type.code)
    }} options={quickTypes.map(item => ({ code: item.code, label: item.label, image: equipmentIllustration(item.code) }))} />}
    <div>
      <button type="button" className="audit-attic-add" disabled={busy || cards.fresh !== null} onClick={() => add('heating')}><Icon name="plus" />Heating equipment</button>
      <button type="button" className="audit-attic-add" disabled={busy || cards.fresh !== null} onClick={() => add('cooling')}><Icon name="plus" />Cooling equipment</button>
    </div>
  </div>
}

export function ZonesWorkspace({ job, allocation, actions, busy, canMap, project, session, snapshot }: Props) {
  const cards = useRecordCards<HvacSystem, string | null>()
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
  const loose = cards.fresh?.context === null ? cards.fresh.record : null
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
        data-review-record={hvacRecordPath(system.id)} onClick={() => {
          const zone = valueOf(system.hvacZoneId)
          if (zone) setExpanded(previous => new Set([...previous, zone]))
          cards.open(system.id)
        }} />)}
      {job.distributionSystems.map(item => <button key={item.id} type="button" tabIndex={-1}
        data-review-record={distributionRecordPath(item.id)} onClick={() => actions.editDistribution(item)} />)}
    </div>
    <div className="audit-zone-board" data-figure={Boolean(project && allocation.mapped)} data-editing={cards.openId !== null}>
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
        actions={actions} busy={busy} canMap={canMap} cards={cards} session={session} snapshot={snapshot} open={expanded.has(summary.zone.id)} toggle={() => toggle(summary.zone.id)} />)}
      {!job.hvacZones.length && <div className="audit-zone-empty">
        <p><strong>No zones yet.</strong> Add a zone here, or define zones in Home Layout by selecting the conditioned
          spaces each system serves. Zones are numbered automatically and shared with Home Layout.</p>
      </div>}
      {(unzoned.length > 0 || orphaned.length > 0 || loose) && <article className="audit-zone-card audit-zone-unassigned" data-open="true"
        aria-label="Equipment not assigned to a zone">
        <div className="audit-zone-header" role="presentation">
          <span className="audit-zone-swatch" aria-hidden="true">?</span>
          <span className="audit-zone-heading"><strong>Not assigned to a zone</strong>
            <span>Equipment and distribution recorded before zones, or not yet assigned. Nothing here is lost.</span></span>
        </div>
        <div className="audit-zone-body">
          <div className="audit-record-stack">{[...(loose ? [loose] : []), ...unzoned.filter(system => system.id !== loose?.id)].map(system => <div key={system.id} className="audit-zone-unzoned">
            <EquipmentCard system={system} isNew={system.id === loose?.id} open={cards.openId === system.id} session={session} snapshot={snapshot} onOpen={() => cards.open(system.id)} onClose={cards.close}
              distribution={<SystemDistribution system={system} job={job} actions={actions} busy={busy} zoneDistributions={[]} />} />
            {job.hvacZones.length > 0 && cards.openId !== system.id && <label className="audit-zone-share">Assign to
              <select value="" disabled={busy} onChange={event => { if (event.target.value) actions.assignSystem(system.id, event.target.value) }}>
                <option value="">Choose zone…</option>
                {allocation.zones.map(zone => <option key={zone.zone.id} value={zone.zone.id}>{zoneLabel(zone.number)}</option>)}
              </select></label>}
          </div>)}</div>
          {orphaned.length > 0 && <h4>Distribution without equipment</h4>}
          {orphaned.map(item => <DistributionRow key={item.id} item={item} actions={actions} />)}
          {!job.hvacZones.length && <AddEquipment zoneId={null} cards={cards} busy={busy} pictures={false} />}
        </div>
      </article>}
    </div>
    </div>
  </>
}
