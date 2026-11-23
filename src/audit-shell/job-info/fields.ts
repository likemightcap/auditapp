import { parseAuditJob, type AuditJob } from '../../domain/audit/model.ts'
import * as f from '../../domain/audit/fields.ts'
import * as s from '../../domain/audit/schema.ts'
import { catalogs, catalogSchema, electricUtilities, gasUtilities, utilityProviderSchema } from '../../domain/options/catalogs.ts'
import { validateAudit } from '../../domain/validation/validateAudit.ts'
import { ownershipFor, parseFieldOwnership, presentField, type FieldOwnershipContext } from '../../domain/audit/fieldOwnership.ts'
import { binding, type BoundField, type BindingContext as Context, type FieldValue as Value } from '../fields/bindings.ts'
import { buildingFields } from '../building/fields.ts'
import type { SubsectionTab } from '../SubsectionNavigation'
import { isNumericInput, type InputCell } from '../fields/fieldInput.ts'
import { jobInputPresets } from '../../domain/options/inputPresets.ts'
import { effectiveFoundation } from '../../measurements/BuildingBridge.ts'
import type { MapMeasurements } from '../../measurements/model.ts'

export type Cell = InputCell
export type Section = 'customer' | 'property' | 'audit' | 'program' | 'bills' | 'household' | 'concerns' | 'notes'
export const sections: readonly (SubsectionTab<Section> & { label: string })[] = [
  { id: 'customer', label: 'Customer information', navLabel: 'Customer', icon: 'users' },
  { id: 'property', label: 'Property information', navLabel: 'Property', icon: 'home' },
  { id: 'audit', label: 'Audit details', navLabel: 'Audit Details', icon: 'job' },
  { id: 'program', label: 'Program information', navLabel: 'Program', icon: 'badge' },
  { id: 'bills', label: 'Utility bill access', navLabel: 'Utility Bills', icon: 'receipt' },
  { id: 'household', label: 'Household', navLabel: 'Household', icon: 'household' },
  { id: 'concerns', label: 'Customer concerns', navLabel: 'Concerns', icon: 'message' },
  { id: 'notes', label: 'Optional notes', navLabel: 'Notes', icon: 'notebook' },
]
export type JobField = BoundField<Section>
const unanswered = (): f.Field<string> => ({ state: 'unanswered' })
function owner(index: number, label: string): JobField {
  return binding(`owner-${index}`, label, 'customer', 'text', f.textField,
    (job) => job.customer.owners[index]?.name ?? unanswered(), (job, value, context) => {
      while (job.customer.owners.length <= index) {
        const slot = `owner-${job.customer.owners.length}`
        job.customer.owners.push({ id: context.id(slot), name: unanswered() })
      }
      job.customer.owners[index].name = value
    })
}
export function contactFor(job: AuditJob, kind: 'phone' | 'email', primary: boolean) {
  return job.customer.contacts.find((contact) => f.valueOf(contact.kind) === kind && f.valueOf(contact.primary) === primary)
}
export function namedContact(job: AuditJob) {
  return job.customer.contacts.find((contact) => contact.kind.state === 'unanswered' &&
    contact.value.state === 'unanswered' && f.valueOf(contact.primary) === false)
}
function contact(kind: 'phone' | 'email', primary: boolean, label: string): JobField {
  const slot = `${kind}-${primary ? 'primary' : 'alternate'}`
  return binding(slot, label, 'customer', kind === 'phone' ? 'tel' : 'email', f.textField,
    (job) => contactFor(job, kind, primary)?.value ?? unanswered(), (job, value, context) => {
      const existing = contactFor(job, kind, primary)
      if (existing) existing.value = value
      else job.customer.contacts.push({
        id: context.id(slot), kind: f.answered(kind, context.provenance),
        primary: f.answered(primary, context.provenance), value, name: unanswered(),
      })
    })
}

export const jobFields: readonly JobField[] = [
  owner(0, 'Homeowner'),
  owner(1, 'Secondary Homeowner'),
  contact('phone', true, 'Primary Phone'), contact('phone', false, 'Secondary Phone'),
  contact('email', true, 'Primary Email'), contact('email', false, 'Secondary Email'),
  ...(['addressLine1', 'addressLine2', 'city', 'state', 'postalCode'] as const).map((key, index) =>
    binding(`/property/${key}`, ['Street address', 'Address line 2', 'City', 'State', 'ZIP / postal code'][index],
      'property', 'text', f.textField, (job) => job.property[key], (job, value) => { job.property[key] = value })),
  binding('/auditMetadata/auditor', 'Auditor', 'audit', 'text', f.textField,
    (job) => job.auditMetadata.auditor, (job, value) => { job.auditMetadata.auditor = value }),
  ...(['auditDate', 'resultsDate'] as const).map((key) => binding(`/auditMetadata/${key}`,
    key === 'auditDate' ? 'Audit date' : 'Results date', 'audit', 'date', f.field(s.date),
    (job) => job.auditMetadata[key], (job, value) => { job.auditMetadata[key] = value })),
  binding('/auditMetadata/jobType', 'Job type', 'audit', 'option', f.field(catalogSchema(catalogs.jobTypes)),
    (job) => job.auditMetadata.jobType, (job, value) => { job.auditMetadata.jobType = value }, catalogs.jobTypes),
  binding('/auditMetadata/stage', 'Audit stage', 'audit', 'option', f.field(catalogSchema(catalogs.auditStages)),
    (job) => job.auditMetadata.stage, (job, value) => { job.auditMetadata.stage = value }, catalogs.auditStages),
  binding('/program/code', 'Funding program', 'program', 'option', f.field(catalogSchema(catalogs.programs)),
    (job) => job.program.code, (job, value) => { job.program.code = value }, catalogs.programs),
  binding('/program/otherDescription', 'Other program description', 'program', 'text', f.textField,
    (job) => job.program.otherDescription, (job, value) => { job.program.otherDescription = value }),
  binding('/billAccess/availability', 'Bills available', 'bills', 'option', f.field(catalogSchema(catalogs.billAvailability)),
    (job) => job.billAccess.availability, (job, value) => { job.billAccess.availability = value }, catalogs.billAvailability),
  binding('/billAccess/retrievalMethod', 'Retrieval method', 'bills', 'option', f.field(catalogSchema(catalogs.retrievalMethods)),
    (job) => job.billAccess.retrievalMethod, (job, value) => { job.billAccess.retrievalMethod = value }, catalogs.retrievalMethods),
  { ...binding('/billAccess/gasUtility', 'Gas Utility', 'bills', 'option', f.field(utilityProviderSchema(gasUtilities)),
    job => job.billAccess.gasUtility, (job, value) => { job.billAccess.gasUtility = value }, gasUtilities),
    unknownChoice: true, contextualStates: ['not_observed', 'not_applicable'] },
  { ...binding('/billAccess/electricUtility', 'Electric Utility', 'bills', 'option', f.field(utilityProviderSchema(electricUtilities)),
    job => job.billAccess.electricUtility, (job, value) => { job.billAccess.electricUtility = value }, electricUtilities),
    unknownChoice: true, contextualStates: ['not_observed', 'not_applicable'] },
  ...(['gasUtilityOther', 'electricUtilityOther'] as const).map(key =>
    binding(`/billAccess/${key}`, key === 'gasUtilityOther' ? 'Other gas provider' : 'Other electric provider',
      'bills', 'text', f.textField, job => job.billAccess[key], (job, value) => { job.billAccess[key] = value })),
  ...(['yearsOwned', 'occupants', 'bedrooms', 'bathrooms'] as const).map((key, index) =>
    ({
      ...binding(`/household/${key}`, ['Years owned', 'Number of occupants', 'Bedrooms', 'Bathrooms'][index],
        'household', 'number', f.numberField, (job) => job.household[key], (job, value) => { job.household[key] = value }),
      numericMode: key === 'occupants' || key === 'bedrooms' ? 'numeric' as const : 'decimal' as const,
      presets: key === 'yearsOwned' ? undefined : jobInputPresets[key],
    })),
  binding('/household/hoa', 'HOA membership', 'household', 'boolean', f.booleanField,
    (job) => job.household.hoa, (job, value) => { job.household.hoa = value }),
  binding('/concerns', 'Customer concerns', 'concerns', 'chips', f.field(s.array(catalogSchema(catalogs.concerns))),
    (job) => job.concerns, (job, value) => { job.concerns = value }, catalogs.concerns),
  ...(['general', 'mechanical', 'weatherization'] as const).map((key, index) =>
    binding(`/notes/${key}`, ['General customer notes', 'Mechanical notes', 'Weatherization notes'][index],
      'notes', 'notes', f.textField, (job) => job.notes[key], (job, value) => { job.notes[key] = value })),
]

export function cellFrom(field: f.Field<Value>, definition?: BoundField): Cell {
  const measurement = field.state === 'answered' && typeof field.value === 'object' && !Array.isArray(field.value) ? field.value : null
  const inFeet = measurement?.unit === 'in' && definition?.measurementUnit === 'ft'
  const factor = inFeet ? 1 / 12 : 1
  return {
    state: field.state,
    input: measurement ? measurement.kind === 'range' ? `${measurement.lower * factor} to ${measurement.upper * factor}` : String(measurement.value * factor) :
      field.state === 'answered' ? Array.isArray(field.value) ? [...field.value] : String(field.value) : '',
    reason: 'reason' in field ? field.reason : '',
    ...(measurement ? { unit: inFeet ? 'ft' : measurement.unit, measurementKind: measurement.kind } :
      definition?.measurementUnit ? { unit: definition.measurementUnit } : {}),
  }
}
export function describeCell(cell: Cell): string {
  if (cell.state !== 'answered') return `${cell.state.replaceAll('_', ' ')}${cell.reason ? `: ${cell.reason}` : ''}`
  return Array.isArray(cell.input) ? cell.input.join(', ') || 'None selected' : cell.input || 'Empty value'
}
export function fieldById(id: string): BoundField {
  const field = jobFields.find((item) => item.id === id) ?? buildingFields.find((item) => item.id === id)
  if (!field) throw new Error(`Unknown audit field: ${id}`)
  return field
}
export function jobFieldKey(job: AuditJob, field: BoundField): string | null {
  if (field.id.startsWith('/')) return field.id
  const ownerIndex = field.id === 'owner-0' ? 0 : field.id === 'owner-1' ? 1 : null
  if (ownerIndex !== null) {
    const owner = job.customer.owners[ownerIndex]
    return owner ? `/customer/owners/${encodeURIComponent(owner.id)}/name` : null
  }
  const contact = field.id === 'additional-contact' ? namedContact(job) :
    contactFor(job, field.kind === 'tel' ? 'phone' : 'email', field.id.endsWith('-primary'))
  return contact ? `/customer/contacts/${encodeURIComponent(contact.id)}/${field.id === 'additional-contact' ? 'name' : 'value'}` : null
}
export function jobFieldPresentation(job: AuditJob, field: BoundField, ownership: FieldOwnershipContext | null) {
  return presentField(field.get(job), ownershipFor(ownership, jobFieldKey(job, field)), ownership?.mode === 'simulation')
}
export function applyEdits(base: AuditJob, cells: Readonly<Record<string, Cell>>, id: Context['id'], ownership: FieldOwnershipContext | null = null, map: MapMeasurements | null = null) {
  const job = parseAuditJob(base)
  const verifiedOwnership = parseFieldOwnership(ownership, base)
  const errors: Record<string, string> = {}
  const provenance: f.Provenance = { source: 'manual', recordedAt: new Date().toISOString(), reference: null }
  for (const [key, cell] of Object.entries(cells)) {
    const field = fieldById(key)
    try {
      if (cell.inputIssue === 'incomplete_date') {
        errors[key] = 'Choose a complete calendar date or clear the date.'
        continue
      }
      if (cell.inputIssue === 'unit_conversion') {
        errors[key] = 'Enter a finite exact pitch below 90 degrees before converting units.'
        continue
      }
      const access = jobFieldPresentation(base, field, verifiedOwnership)
      if (!access.editable) {
        errors[key] = `${field.label} is read-only. ${access.caption}`
        continue
      }
      let value: f.Field<Value>
      if (cell.state === 'unanswered') value = { state: 'unanswered' }
      else if (cell.state !== 'answered') value = { state: cell.state, reason: cell.reason }
      else {
        const input = typeof cell.input === 'string' ? cell.input.trim() : cell.input
        if (input === '') value = { state: 'unanswered' }
        else {
          if (field.kind === 'number' && (typeof input !== 'string' || !isNumericInput(input))) {
            throw new s.AuditDataError(key, 'Enter a finite number.')
          }
          if (field.kind === 'number' && Number(input) < 0) {
            throw new s.AuditDataError(key, 'Value must not be negative.')
          }
          if (field.kind === 'email' && (typeof input !== 'string' || !/^[^\s@]+@[^\s@]+$/.test(input))) {
            throw new s.AuditDataError(key, 'Enter an email address with a name and domain.')
          }
          if (field.kind === 'boolean' && input !== 'true' && input !== 'false') {
            throw new s.AuditDataError(key, 'Choose Yes or No.')
          }
          value = f.answered(field.kind === 'number'
            ? field.measurementUnit ? { kind: 'exact', value: Number(input), unit: cell.unit ?? field.measurementUnit } : Number(input)
            : field.kind === 'boolean' ? input === 'true' : input, provenance)
        }
      }
      field.set(job, value, { id, provenance })
    } catch (error) {
      if (!(error instanceof s.AuditDataError)) throw error
      errors[key] = field.kind === 'date' ? 'Enter a valid calendar date (YYYY-MM-DD).' : error.message
    }
  }
  const validationJob = map ? { ...job, building: { ...job.building, foundation: effectiveFoundation(job, map) } } : job
  for (const issue of validateAudit(validationJob)) {
    if (issue.severity !== 'error') continue
    if (issue.module === 'job' && jobFields.some(field => field.id === issue.path)) errors[issue.path] = issue.message
    if (issue.module === 'building' && Object.keys(cells).some(key => key.startsWith('/building/'))) {
      if (buildingFields.some(field => field.id === issue.path)) errors[issue.path] = issue.message
      if (issue.path === '/building/foundation') errors['/building/foundation/complete'] = issue.message
    }
  }
  return { job, errors }
}
