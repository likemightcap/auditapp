import { answered, valueOf, type Field } from '../../domain/audit/fields.ts'
import type { AttachmentSection, AuditJob } from '../../domain/audit/model.ts'
import { catalogs } from '../../domain/options/catalogs.ts'

type Text = Field<string>
type RecordNote = { id: string; notes: Text }
export interface NoteBinding {
  key: string
  subsection: string
  label: string
  read: Text
  path?: string
  recordId?: string
  write: (value: Text) => void
}
export type NoteGroup = { id: string; navLabel: string; floorId?: string }
const blank: Text = { state: 'unanswered' }

export function noteBindings(job: AuditJob, section: AttachmentSection, groups: readonly NoteGroup[]): NoteBinding[] {
  const notes: NoteBinding[] = groups.filter(({ id }) => section !== 'job' || id !== 'concerns').map(({ id, navLabel, floorId }) => {
    const scoped = job.contextualNotes.find(note => note.section === section &&
      note.subsection === (floorId ? 'overview' : id) && note.floorId === (floorId ?? null))
    return { key: `general:${id}`, subsection: id, label: `General ${navLabel} notes`, read: scoped?.text ?? blank,
      write: value => {
        if (scoped) scoped.text = value
        else if (value.state !== 'unanswered') job.contextualNotes.push({ id: crypto.randomUUID(), section,
          subsection: floorId ? 'overview' : id, floorId: floorId ?? null, text: value, createdAt: new Date().toISOString() })
      } }
  })
  const field = (key: string, subsection: string, label: string, read: Text, write: NoteBinding['write'], recordId?: string) =>
    notes.push({ key, subsection, label, read, write, recordId, path: key })
  const records = <T extends RecordNote>(subsection: string, path: string, label: string, entries: readonly T[],
    title?: (record: T, index: number) => string | undefined) => entries.forEach((record, index) =>
    field(`${path}/${encodeURIComponent(record.id)}/notes`, subsection,
      title?.(record, index) || `${label} ${index + 1}`, record.notes, value => { record.notes = value }, record.id))
  if (section === 'job') {
    for (const [key, subsection, label] of [
      ['general', 'concerns', 'General customer notes'], ['mechanical', 'legacy', 'Mechanical notes'],
      ['weatherization', 'legacy', 'Weatherization notes'],
    ] as const) field(`/notes/${key}`, subsection, label, job.notes[key], value => { job.notes[key] = value })
  }
  if (section === 'building') {
    field('/building/solar/notes', 'systems', 'Solar system', job.building.solar.notes, value => { job.building.solar.notes = value })
    field('/building/cooking/notes', 'systems', 'Cooking equipment', job.building.cooking.notes, value => { job.building.cooking.notes = value })
  }
  if (section === 'envelope') {
    const e = job.envelope
    records('attics', '/envelope/attics', 'Attic', e.attics, item => valueOf(item.name))
    records('attics', '/envelope/ceilings', 'Insulation area', e.ceilings, (item, i) =>
      `${catalogs.ceilingTypes.find(option => option.code === valueOf(item.type))?.label ?? 'Insulation'} area ${i + 1}`)
    records('attics', '/envelope/entrances', 'Attic entrance', e.entrances)
    records('walls', '/envelope/walls', 'Wall system', e.walls)
    records('openings', '/envelope/windows', 'Window', e.windows)
    records('openings', '/envelope/skylights', 'Skylight', e.skylights)
    records('openings', '/envelope/doors', 'Door', e.doors)
    records('floors', '/envelope/floors', 'Floor assembly', e.floors)
    records('foundations', '/envelope/foundations', 'Foundation', e.foundations)
    e.foundations.forEach((parent, index) => records('foundations',
      `/envelope/foundations/${encodeURIComponent(parent.id)}/assemblies`, `Foundation ${index + 1} assembly`, parent.assemblies))
  }
  if (section === 'hvac-dhw') {
    // General notes saved under the former Heating, Cooling and Distribution subsections stay editable in Zones.
    for (const [id, label] of [['heating', 'Heating'], ['cooling', 'Cooling'], ['distribution', 'Distribution']] as const) {
      const legacy = job.contextualNotes.find(note => note.section === section && note.subsection === id && note.floorId === null)
      if (legacy) field(`general:${id}`, 'zones', `Earlier ${label} notes`, legacy.text, value => { legacy.text = value })
    }
    job.hvacZones.forEach((record, index) => field(`/hvacZones/${encodeURIComponent(record.id)}/notes`, 'zones',
      `Zone ${index + 1} - Zone notes`, record.notes, value => { record.notes = value }, record.id))
    job.hvacSystems.forEach((record, index) => {
      const name = `${catalogs.equipmentTypes.find(option => option.code === valueOf(record.type))?.label ?? 'Equipment'} ${index + 1}`
      const path = `/hvacSystems/${encodeURIComponent(record.id)}`
      field(`${path}/notes`, 'zones', `${name} - Equipment notes`,
        record.notes, value => { record.notes = value }, record.id)
    })
    records('zones', '/distributionSystems', 'Distribution system', job.distributionSystems, item => valueOf(item.name))
    records('water', '/waterHeaters', 'Water heater', job.waterHeaters, item => valueOf(item.identity.model))
  }
  if (section === 'testing') {
    const t = job.testing
    records('safety', '/testing/safety', 'Concern', t.safety, item => {
      const label = catalogs.safetyObservations.find(option => option.code === valueOf(item.observation))?.label ?? 'Concern'
      return valueOf(item.present) === true ? label : `${label} (historical)`
    })
    records('blower', '/testing/blowerTests', 'Blower door test', t.blowerTests)
    records('blower', '/testing/pressures', 'Pressure observation', t.pressures)
    field('/testing/airLeakage/notes', 'blower', 'Air leakage notes', t.airLeakage.notes, value => { t.airLeakage.notes = value })
    records('caz', '/testing/caz', 'Combustion zone', t.caz, item => valueOf(item.name))
    records('caz', '/testing/screening', 'Screening', t.screening)
    records('caz', '/testing/zoneAssessments', 'Zone assessment', t.zoneAssessments)
    records('caz', '/testing/combustionAppliances', 'Combustion appliance', t.combustionAppliances)
    records('caz', '/testing/combustionTests', 'Combustion test', t.combustionTests)
    records('duct', '/testing/ductTests', 'Duct test', t.ductTests)
    records('ventilation', '/testing/ventilation', 'Ventilation system', t.ventilation)
  }
  return notes
}

export interface NoteEdit { key: string; original: Text; text: string }
export function applyNoteEdits(job: AuditJob, section: AttachmentSection, groups: readonly NoteGroup[], edits: readonly NoteEdit[],
  canEdit: (path: string) => boolean) {
  const bindings = new Map(noteBindings(job, section, groups).map(note => [note.key, note]))
  for (const edit of edits) {
    const binding = bindings.get(edit.key)
    if (!binding) throw new Error('A note owner is no longer available. The draft was retained.')
    if (binding.path && !canEdit(binding.path)) throw new Error('A note is managed by another source. The draft was retained.')
    const text = edit.text.trim()
    if (binding.read.state === 'answered' && binding.read.value === text || binding.read.state === 'unanswered' && !text) continue
    if (JSON.stringify(binding.read) !== JSON.stringify(edit.original)) {
      throw new Error(`${binding.label} changed elsewhere. Review the saved text before overwriting it.`)
    }
    binding.write(text ? answered(text, { source: 'manual', recordedAt: new Date().toISOString(), reference: null }) : blank)
  }
}
