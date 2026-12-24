import { answered, valueOf } from '../../domain/audit/fields'
import { doorSchema, windowSchema, type AuditJob } from '../../domain/audit/model'
import { identifier } from '../../domain/audit/schema'
import { catalogs } from '../../domain/options/catalogs'
import { isLayoutManaged } from '../../domain/envelope/layoutOpenings'
import { formatMeasurement, formatMeasurementDifference } from '../fields/measurementFormatting'
import { ChoiceEntry, MeasureEntry, TextEntry } from '../fields/Entries'
import { Icon } from '../Icon'
import { illustration } from '../illustrations'
import { EntryGroup, MoreDetails, RecordCard } from '../RecordCard'
import { useRecordCards, useRecordEditor } from '../useRecordEditor'
import type { AtticSession, AtticSnapshot } from './AtticSession'
import { EnvelopeMapLinks } from './EnvelopeMapLinks'
import { fieldArea } from './envelopeFieldModel'
import { amount, unanswered } from './InsulationEntry'
import { measuredOpeningArea, openingMapKinds as mapKinds, type OpeningKind } from './openingArea'
import { mappedOpeningCount, openingCountSummary } from './openingSystems'

type Window = AuditJob['envelope']['windows'][number]
type Door = AuditJob['envelope']['doors'][number]
type Shared = { session: AtticSession; snapshot: AtticSnapshot; open: boolean; isNew: boolean; onOpen: () => void; onClose: () => void }
const titles: Record<OpeningKind, string> = { windows: 'Windows', skylights: 'Skylights', doors: 'Exterior doors' }
const pictures = { windows: 'open-window', skylights: 'open-skylight', doors: 'open-door' } as const
const label = (options: readonly { code: string; label: string }[], code: string | undefined) => options.find(option => option.code === code)?.label
const lists = { windows: (job: AuditJob) => job.envelope.windows, skylights: (job: AuditJob) => job.envelope.skylights, doors: (job: AuditJob) => job.envelope.doors }
const Fixed = ({ name, text }: { name: string; text: string | undefined }) => <div className="audit-entry"><div className="audit-field-heading"><span className="audit-info-label">{name}</span></div>
  <p className="audit-entry-fixed"><Icon name="layout" />{text ?? 'Not specified'}</p></div>
const countValue = (count: number | undefined) => count === undefined ? undefined : `× ${count}`

function MappedOpenings({ kind, record, snapshot, modify }: {
  kind: OpeningKind; record: Window | Door; snapshot: AtticSnapshot
  modify: ReturnType<typeof useRecordEditor<Window>>['modify'] | ReturnType<typeof useRecordEditor<Door>>['modify']
}) {
  const link = snapshot.preferences.envelopeLinks.find(item => item.kind === mapKinds[kind] && item.recordId === record.id)
  const mapped = measuredOpeningArea(snapshot, kind, link?.objects ?? []), area = fieldArea(record.area)
  const difference = area !== null && mapped !== null ? formatMeasurementDifference(Math.abs(area - mapped), 'area') : null
  return <>
    <EnvelopeMapLinks kind={mapKinds[kind]} recordId={record.id} snapshot={snapshot} modify={mutate => modify((_: unknown, settings) => mutate(settings))} />
    {mapped !== null && <p className="audit-entry-note">From Home Layout: {formatMeasurement(mapped, 'area')} ft².{difference ? ` The entered area differs by ${difference} ft² and stays in use.` : ''}{' '}
      <button type="button" className="audit-attic-link" onClick={() => modify((next: { area: Window['area'] }) => {
        next.area = answered({ kind: 'exact', value: mapped, unit: 'sq_ft' }, { source: 'map_geometry', reference: snapshot.layout?.id ?? null, recordedAt: new Date().toISOString() })
      })}>Use Layout Value</button></p>}
    {link && mapped === null && kind !== 'skylights' && <p className="audit-entry-note">Mapped openings need review. The entered area is unchanged.</p>}
  </>
}
const managedNote = (noun: string, set: string) => `This ${noun} comes from Home Layout, which sets its ${set} and count. Change those there; complete the rest here.`

function WindowCard({ record: initial, kind, session, snapshot, open, isNew, onOpen, onClose }: Shared & { record: Window; kind: 'windows' | 'skylights' }) {
  const editor = useRecordEditor<Window>({ session, snapshot, list: lists[kind], initial, isNew, keepUntouched: valueOf(initial.count) !== undefined })
  const { record, modify, check } = editor
  const managed = isLayoutManaged(record), noun = kind === 'windows' ? 'window' : 'skylight'
  const glazing = label(catalogs.glazingTypes, valueOf(record.glazing)), frame = label(catalogs.frameTypes, valueOf(record.frame)), count = valueOf(record.count)
  const u = amount(record.uFactor), shgc = amount(record.shgc)
  return <RecordCard path={`/envelope/${kind}/${encodeURIComponent(record.id)}`} title={[glazing, frame].filter(Boolean).join(' · ') || (isNew ? `New ${noun} type` : `${noun[0].toUpperCase()}${noun.slice(1)} type`)} subtitle="Saves as you go"
    icon="window" picture={illustration(pictures[kind])} source={managed && 'Home Layout'} value={countValue(count)}
    open={open} isNew={isNew} changed={editor.changed} blocked={editor.blocked}
    facts={[u !== null && `U-${u}`, shgc !== null && `SHGC ${shgc}`, valueOf(record.notes)]}
    missing={[unanswered(record.glazing) && 'glazing', unanswered(record.frame) && 'frame', unanswered(record.count) && 'count']}
    onOpen={onOpen} onDone={() => { editor.finish(); onClose() }} onCancel={() => { if (isNew) { editor.remove(); onClose() } else editor.undo() }}
    onDelete={managed ? undefined : () => { editor.remove(); onClose() }} deleteNote={`Delete this ${noun} type?`}>
    {managed && <p className="audit-entry-note">{managedNote(`${noun} type`, 'glazing, frame')}</p>}
    <EntryGroup>
      {managed ? <Fixed name="Glazing" text={glazing} /> : <ChoiceEntry label="Glazing" options={catalogs.glazingTypes} value={record.glazing} onChange={field => modify(next => { next.glazing = field })} />}
      {managed ? <Fixed name="Frame" text={frame} /> : <ChoiceEntry label="Frame" options={catalogs.frameTypes} value={record.frame} onChange={field => modify(next => { next.frame = field })} />}
      {managed ? <Fixed name="Count" text={count === undefined ? undefined : String(count)} /> :
        <MeasureEntry label="Count" scalar integer step={1} value={record.count} onInvalid={check('count')} onChange={field => modify(next => { next.count = field })} />}
      <MeasureEntry label="U-factor" unit="btu_per_hour_sq_ft_deg_f" unitLabel="U" value={record.uFactor} onInvalid={check('u')} onChange={field => modify(next => { next.uFactor = field })} />
      <MeasureEntry label="SHGC" unit="ratio" unitLabel="0–1" max={1} value={record.shgc} onInvalid={check('shgc')} onChange={field => modify(next => { next.shgc = field })} />
    </EntryGroup>
    <MoreDetails label={managed ? 'Notes' : 'Mapped openings & notes'}>
      {!managed && <MappedOpenings kind={kind} record={record} snapshot={snapshot} modify={modify} />}
      <TextEntry label="Notes" multiline value={record.notes} onChange={field => modify(next => { next.notes = field })} />
    </MoreDetails>
  </RecordCard>
}
function DoorCard({ record: initial, session, snapshot, open, isNew, onOpen, onClose }: Shared & { record: Door }) {
  const editor = useRecordEditor<Door>({ session, snapshot, list: lists.doors, initial, isNew })
  const { record, modify, check } = editor
  const managed = isLayoutManaged(record)
  const type = label(catalogs.doorTypes, valueOf(record.type)), glass = label(catalogs.glassCoverage, valueOf(record.glassCoverage)), count = valueOf(record.count)
  const linked = snapshot.preferences.envelopeLinks.some(link => link.kind === 'door' && link.recordId === record.id)
  return <RecordCard path={`/envelope/doors/${encodeURIComponent(record.id)}`} title={type ?? (isNew ? 'New exterior door' : 'Exterior door')} subtitle="Saves as you go"
    icon="door" picture={illustration(pictures.doors)} source={managed && 'Home Layout'} value={countValue(count)}
    open={open} isNew={isNew} changed={editor.changed} blocked={editor.blocked} facts={[glass && `Glass: ${glass.toLowerCase()}`, valueOf(record.notes)]}
    missing={[unanswered(record.type) && 'door type', unanswered(record.glassCoverage) && 'glass coverage', unanswered(record.count) && 'count']}
    onOpen={onOpen} onDone={() => { editor.finish(); onClose() }} onCancel={() => { if (isNew) { editor.remove(); onClose() } else editor.undo() }}
    onDelete={managed ? undefined : () => { editor.remove(); onClose() }} deleteNote="Delete this door type?">
    {managed && <p className="audit-entry-note">{managedNote('door type', 'door type, glass coverage')} Home Layout does not tell exterior from interior doors, so the count includes every door placed there.</p>}
    <EntryGroup>
      {managed ? <Fixed name="Door type" text={type} /> : <ChoiceEntry label="Door type" options={catalogs.doorTypes} value={record.type} onChange={field => modify(next => { next.type = field })} />}
      {managed ? <Fixed name="Glass coverage" text={glass} /> : <ChoiceEntry label="Glass coverage" options={catalogs.glassCoverage} value={record.glassCoverage} onChange={field => modify(next => { next.glassCoverage = field })} />}
      {managed ? <Fixed name="Count" text={count === undefined ? undefined : String(count)} /> :
        <MeasureEntry label="Count" scalar integer step={1} value={record.count} onInvalid={check('count')} onChange={field => modify(next => { next.count = field })} />}
    </EntryGroup>
    <MoreDetails label={linked && !managed ? 'Mapped openings & notes' : 'Notes'}>
      {linked && !managed && <MappedOpenings kind="doors" record={record} snapshot={snapshot} modify={modify} />}
      <TextEntry label="Notes" multiline value={record.notes} onChange={field => modify(next => { next.notes = field })} />
    </MoreDetails>
  </RecordCard>
}

export function OpeningsSection({ session, snapshot }: { session: AtticSession; snapshot: AtticSnapshot }) {
  const cards = useRecordCards<Window | Door, OpeningKind>()
  const job = snapshot.draft
  if (!job) return null
  return <div className="audit-assembly-sections">{(['windows', 'skylights', 'doors'] as const).map(kind => {
    const mapped = mappedOpeningCount(snapshot, kind), summary = openingCountSummary(job.envelope[kind], mapped)
    const fresh = cards.fresh?.context === kind ? cards.fresh.record : null
    const records: (Window | Door)[] = [...(fresh ? [fresh] : []), ...job.envelope[kind].filter(item => item.id !== fresh?.id)]
    return <section key={kind} className="audit-attic-category" aria-label={titles[kind]}>
      <div className="audit-assembly-heading"><img src={illustration(pictures[kind])} alt="" />
        <div><strong>{titles[kind]}</strong><small>{summary.recorded} {summary.recorded === 1 ? 'opening' : 'openings'} in {job.envelope[kind].length} {job.envelope[kind].length === 1 ? 'type' : 'types'}
          {!summary.complete && ' · some counts missing'}{mapped !== null && ` · Home Layout: ${mapped}`}</small>
          {summary.difference !== null && summary.difference !== 0 && <small className="audit-record-missing">Recorded total differs from Home Layout by {Math.abs(summary.difference)}</small>}</div>
        <button type="button" className="audit-attic-add" disabled={fresh !== null} onClick={() => {
          const record = kind === 'doors' ? doorSchema.create() : windowSchema.create()
          record.id = identifier.create()
          if (job.envelope[kind].length === 0 && mapped !== null)
            record.count = answered(mapped, { source: 'map_geometry', reference: snapshot.layout?.id ?? null, recordedAt: new Date().toISOString() })
          cards.add(record as Window | Door, kind)
        }}><Icon name="plus" />Add {kind === 'doors' ? 'exterior door' : kind === 'windows' ? 'window type' : 'skylight type'}</button></div>
      <div className="audit-record-stack">{records.map(record => {
        const shared = { session, snapshot, isNew: record.id === fresh?.id, open: cards.openId === record.id, onOpen: () => cards.open(record.id), onClose: cards.close }
        return kind === 'doors' ? <DoorCard key={record.id} record={record as Door} {...shared} /> : <WindowCard key={record.id} kind={kind} record={record as Window} {...shared} />
      })}</div>
    </section>
  })}</div>
}
