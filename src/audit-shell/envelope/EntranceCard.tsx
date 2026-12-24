import { valueOf } from '../../domain/audit/fields'
import type { AuditJob } from '../../domain/audit/model'
import { catalogs } from '../../domain/options/catalogs'
import { EntryGroup, MoreDetails, RecordCard } from '../RecordCard'
import { ChoiceEntry, MeasureEntry, TextEntry, YesNoEntry } from '../fields/Entries'
import { formatMeasurement } from '../fields/measurementFormatting'
import { useRecordEditor } from '../useRecordEditor'
import type { AtticSession, AtticSnapshot } from './AtticSession'
import { entranceDimensionPresets } from './atticModel'
import { amount, unanswered } from './InsulationEntry'

type Entrance = AuditJob['envelope']['entrances'][number]
const list = (job: AuditJob) => job.envelope.entrances
export function EntranceCard({ entrance, index, isNew, open, session, snapshot, onOpen, onClose }: {
  entrance: Entrance; index: number; isNew: boolean; open: boolean; session: AtticSession; snapshot: AtticSnapshot; onOpen: () => void; onClose: () => void
}) {
  const editor = useRecordEditor({ session, snapshot, list, initial: entrance, isNew })
  const { record, modify, check } = editor
  const attics = snapshot.draft?.envelope.attics ?? []
  const width = amount(record.width), length = amount(record.length)
  const type = catalogs.entranceTypes.find(item => item.code === valueOf(record.type))?.label
  return <RecordCard path={`/envelope/entrances/${encodeURIComponent(record.id)}`} title={type ?? (isNew ? 'New attic entrance' : `Entrance ${index + 1}`)} subtitle="Saves as you go" icon="attic"
    open={open} isNew={isNew} changed={editor.changed} blocked={editor.blocked}
    facts={[valueOf(record.location), width !== null && length !== null && `${formatMeasurement(width, 'length')}″ × ${formatMeasurement(length, 'length')}″`,
      valueOf(record.insulated) === true ? 'Insulated' : valueOf(record.insulated) === false ? 'Not insulated' : null,
      valueOf(record.sealed) === true ? 'Sealed' : valueOf(record.sealed) === false ? 'Not sealed' : null]}
    missing={[unanswered(record.type) && 'type', unanswered(record.location) && 'location']}
    onOpen={onOpen} onDone={() => { editor.finish(); onClose() }} onCancel={() => { if (isNew) { editor.remove(); onClose() } else editor.undo() }}
    onDelete={() => { editor.remove(); onClose() }} deleteNote="Delete this entrance?">
    <EntryGroup>
      <ChoiceEntry label="Entrance type" options={catalogs.entranceTypes} value={record.type} onChange={field => modify(next => { next.type = field })} />
      <TextEntry label="Location" value={record.location} placeholder="Hallway, closet..." onChange={field => modify(next => { next.location = field })} />
      {(['width', 'length'] as const).map(key => <MeasureEntry key={key} label={key === 'width' ? 'Width' : 'Length / height'} unit="in" presets={entranceDimensionPresets.map(Number)}
        value={record[key]} onInvalid={check(key)} onChange={field => modify(next => { next[key] = field })} />)}
      <YesNoEntry label="Insulated" value={record.insulated} onChange={field => modify(next => { next.insulated = field })} />
      <YesNoEntry label="Weatherstripped / sealed" value={record.sealed} onChange={field => modify(next => { next.sealed = field })} />
    </EntryGroup>
    <MoreDetails label="Notes">
      {attics.length > 1 && <ChoiceEntry label="Attic" select observations={false} value={record.atticId} options={attics.map((attic, at) => ({ code: attic.id, label: valueOf(attic.name) || `Attic ${at + 1}` }))}
        onChange={field => modify(next => { next.atticId = field })} />}
      <TextEntry label="Approximate size / description" value={record.approximateSizeDescription} onChange={field => modify(next => { next.approximateSizeDescription = field })} />
      <TextEntry label="Notes" multiline value={record.notes} onChange={field => modify(next => { next.notes = field })} />
    </MoreDetails>
  </RecordCard>
}
