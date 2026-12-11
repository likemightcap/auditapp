import type { AuditJob } from '../../domain/audit/model.ts'
import { answered, valueOf } from '../../domain/audit/fields.ts'
import { catalogs, ductLeakageAssumptions, electricUtilities, gasUtilities } from '../../domain/options/catalogs.ts'
import { collectObservations } from '../../domain/validation/applicability.ts'
import { resolveBuildingMeasurements } from '../../measurements/BuildingBridge.ts'
import { resolveArea } from '../../measurements/MeasurementBridge.ts'
import type { MapMeasurements, MeasurementSettings } from '../../measurements/model.ts'
import { blowerResult } from '../diagnostics/blowerMath.ts'
import { hasSeparateComponents } from '../mechanical/mechanicalModel.ts'

export const reportCoverage = [
  ['Property & audit overview', ['customer', 'property', 'auditMetadata', 'program', 'billAccess', 'concerns', 'utilityScope', 'utilities', 'unresolvedObservations']],
  ['Building & household', ['building', 'household']],
  ['Building envelope', ['envelope']],
  ['HVAC & domestic hot water', ['equipmentScope', 'loadGroups', 'hvacZones', 'hvacSystems', 'distributionSystems', 'waterHeaters', 'thermostatScope', 'thermostats', 'improvements']],
  ['Diagnostics & safety', ['testing']],
  ['Notes', ['notes', 'contextualNotes']],
] as const satisfies readonly (readonly [string, readonly (keyof AuditJob)[]])[]

export interface ReportLine { label: string; text: string; path: string }
export interface ReportGroup { title: string; lines: ReportLine[]; children: ReportGroup[] }
export interface ReportData { address: string; addressDetails: string; date?: string; status: string; groups: ReportGroup[]; recordTitles: ReadonlyMap<string, string> }

const labels: Record<string, string> = {
  auditMetadata: 'Audit details', billAccess: 'Utility bills', contextualNotes: 'Section and floor notes',
  unresolvedObservations: 'Unresolved source observations', hvacSystems: 'HVAC systems', waterHeaters: 'Water heaters',
  cfm50: 'Airflow at 50 Pa', ach50: 'Air changes per hour at 50 Pa', afue: 'AFUE', hspf: 'HSPF', hspf2: 'HSPF2',
  seer: 'SEER', seer2: 'SEER2', eer: 'EER', eer2: 'EER2', ceer: 'CEER', ef: 'EF', uef: 'UEF', cop: 'COP',
  caz: 'Combustion appliance zones', cazStatus: 'Combustion appliance zone testing', hoa: 'Homeowners association',
  sourcePage: 'Source page', frame_floor: 'Frame floor', safetyReviews: 'Safety categories reviewed',
  gasUtilityOther: 'Other gas utility', electricUtilityOther: 'Other electric utility', notes: 'Notes',
  equipmentScope: 'Equipment assessment scope', hvac: 'HVAC', waterHeatersScope: 'Water heater scope',
  heatingLoadPercent: 'Heating load share', coolingLoadPercent: 'Cooling load share',
  hvacZones: 'HVAC zones', hvacZone: 'HVAC zone', zoneHeatingSharePercent: 'Share of zone heating load',
  zoneCoolingSharePercent: 'Share of zone cooling load',
}
const singular: Record<string, string> = {
  owners: 'Homeowner', contacts: 'Contact', ceilings: 'Ceiling assembly', attics: 'Attic', entrances: 'Attic entrance',
  windows: 'Window type', skylights: 'Skylight type', doors: 'Door type', walls: 'Wall assembly', floors: 'Floor assembly',
  foundations: 'Foundation assessment', insulation: 'Insulation layer', hvacSystems: 'HVAC system',
  waterHeaters: 'Water heater', distributionSystems: 'Distribution system', loadGroups: 'Load group', hvacZones: 'Zone',
  blowerTests: 'Blower door test', ductTests: 'Duct leakage test', pressures: 'Pressure observation',
  combustionTests: 'Combustion test', caz: 'Combustion appliance zone', safety: 'Safety observation',
  safetyReviews: 'Safety category', zoneAssessments: 'Zone assessment', ventilation: 'Ventilation system',
  contextualNotes: 'Section note', periods: 'Billing period', utilities: 'Utility account', schedules: 'Schedule entry',
}
const units: Record<string, string> = {
  sq_ft: 'sq ft', cu_ft: 'cu ft', btu_per_hour: 'Btu/h', btu_per_wh: 'Btu/Wh', deg_f: '°F', deg_c: '°C',
  pa: 'Pa', percent: '%', kw: 'kW', kwh: 'kWh', usd: 'USD', cfm: 'CFM', us_gallons: 'US gal',
  ppm: 'ppm', r_value: 'R-value', rise_per_12: 'rise per 12 in', air_changes_per_hour: 'ACH',
  percent_lel: '% LEL', percent_volume: '% by volume', ratio: '', degrees: '°', ccf: 'CCF', mcf: 'MCF',
}
const stateLabels: Record<string, string> = { unknown: 'Unknown', not_observed: 'Not observed', not_applicable: 'Not applicable' }
const sourceLabels: Record<string, string> = {
  map_geometry: 'Home Layout', measured: 'Measured', calculated: 'Calculated', imported: 'Imported',
  modeling_assumption: 'Modeling assumption',
}
const catalogByKey: Partial<Record<string, keyof typeof catalogs>> = {
  code: 'programs', jobTemplate: 'jobTemplates', stage: 'jobStages', availability: 'billAvailability',
  retrievalMethod: 'retrievalMethods', concerns: 'concerns', homeType: 'homeTypes', attachedType: 'attachedTypes', orientation: 'orientations',
  fuel: 'fuels', observation: 'safetyObservations', equipmentLocation: 'mechanicalLocations', flow: 'flowDirections',
  venting: 'ventingTypes', role: 'componentRoles', distributionBasis: 'distributionBases', shielding: 'shieldingTypes',
  casing: 'doorTypes', schedule: 'operatingSchedules', cazStatus: 'cazTestingStates', testingStatus: 'cazTestingStates',
  material: 'insulationTypes', construction: 'wallConstruction', glazing: 'glazingTypes', frame: 'frameTypes',
  siding: 'sidingTypes', conditioning: 'conditioning', access: 'accessStates', wallCondition: 'basementWallConditions',
  insulationType: 'ductInsulationTypes', crawlCondition: 'crawlConditions', crawlInsulationConfiguration: 'crawlInsulationConfigurations',
  floorAboveUnconditioned: 'unconditionedFloorLocations',
  condition: 'equipmentConditions',
}
const catalogByParent: Partial<Record<string, keyof typeof catalogs>> = {
  hvacSystems: 'equipmentTypes', waterHeaters: 'waterHeaterTypes', distributionSystems: 'distributionTypes',
  ventilation: 'ventilationTypes', foundations: 'foundationTypes', ceilings: 'ceilingTypes', entrances: 'entranceTypes',
  assemblies: 'foundationAssemblyTypes', floors: 'floorTypes', doors: 'doorTypes', thermostats: 'thermostatTypes',
  insulation: 'insulationTypes', tankInsulation: 'insulationTypes', pipeInsulation: 'insulationTypes',
}
const crop = (value: string) => value.trim()
export const reportLabel = (key: string) => labels[key] ??
  key.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replaceAll('_', ' ').replace(/^./, letter => letter.toUpperCase())
const isObject = (value: unknown): value is Record<string, unknown> => Boolean(value && typeof value === 'object' && !Array.isArray(value))
const textValue = (value: unknown): string => isObject(value) && value.state === 'answered' && typeof value.value === 'string' ? crop(value.value) : ''
const number = (value: number) => value.toLocaleString('en-US', { maximumSignificantDigits: 12 })
const metadata = new Set(['id', 'createdAt', 'updatedAt', 'marker', 'attachmentReference', 'evidenceIds', 'importedReference', 'decisionReference', 'layoutSource'])
const alwaysHidden = new Set(['/building/cooking/suspectedFuelLeak', '/building/cooking/leakTestState'])
const sections: Record<string, string> = { job: 'Job', building: 'Building', envelope: 'Envelope', 'hvac-dhw': 'HVAC & DHW', testing: 'Diagnostics & safety', layout: 'Home Layout' }

function displayCode(value: string, key: string, parent: string): string {
  const catalog = (key === 'type' && catalogByParent[parent]) || (key === 'category' && parent === 'hvacSystems' ? 'equipmentCategories' : undefined) ||
    catalogByKey[key] || (key === 'status' && !parent ? 'jobStatuses' : undefined)
  const set = key === 'gasUtility' ? gasUtilities : key === 'electricUtility' ? electricUtilities :
    key === 'assumption' ? ductLeakageAssumptions : catalog ? catalogs[catalog] : undefined
  const option = set?.find(item => item.code === value)
  return option?.label ?? (value === 'heat_pump' ? 'Heat pump' : reportLabel(value))
}

function display(value: unknown, key: string, parent: string, observation = false): string {
  if (typeof value === 'boolean') return value ? 'Yes' : 'No'
  if (typeof value === 'number') return `${/Year$|^yearBuilt$/.test(key) ? String(value) : number(value)}${key === 'percent' || key.endsWith('Percent') || parent === 'sharedWalls' || parent === 'foundation' && ['basement', 'crawlspace', 'slab', 'frame_floor', 'other'].includes(key) ? '%' : ''}`
  if (typeof value === 'string') return crop(value) && (observation ? crop(value) : displayCode(value, key, parent))
  if (Array.isArray(value)) return value.filter(item => typeof item === 'string').map(item => displayCode(item, key, parent)).join(', ')
  if (!isObject(value)) return ''
  if (typeof value.unit === 'string') {
    const suffix = units[value.unit] ?? value.unit.replaceAll('_', ' ')
    const quantity = value.kind === 'range' && typeof value.lower === 'number' && typeof value.upper === 'number'
      ? `${number(value.lower)}–${number(value.upper)}` : typeof value.value === 'number'
        ? `${value.kind === 'estimate' ? 'Approx. ' : ''}${number(value.value)}` : ''
    return quantity && `${quantity}${suffix && `${suffix === '%' || suffix === '°' ? '' : ' '}${suffix}`}`
  }
  if (value.state === 'answered') {
    const raw = value.value
    const source = isObject(value.provenance) && typeof value.provenance.source === 'string' ? sourceLabels[value.provenance.source] : ''
    const text = display(raw, key, parent, typeof raw === 'string' && !catalogByKey[key] &&
      !['type', 'gasUtility', 'electricUtility', 'assumption', 'mode', 'methodCode'].includes(key) &&
      !(key === 'category' && parent === 'hvacSystems'))
    return text && (source ? `${text} (${source})` : text)
  }
  if (typeof value.state === 'string' && stateLabels[value.state]) {
    return `${stateLabels[value.state]}${typeof value.reason === 'string' && crop(value.reason) ? ` — ${crop(value.reason)}` : ''}`
  }
  return ''
}

export function replaceBuilding(job: AuditJob, map: MapMeasurements | null) {
  if (!map) return job
  const { foundation, ...effective } = resolveBuildingMeasurements(map, job)
  const savedVolume = job.building.conditionedVolume
  const volume = map.conditionedVolume
  return { ...job, building: { ...job.building, ...Object.fromEntries(Object.entries(effective).map(([key, item]) => [key, item.effective])),
    foundation: { ...job.building.foundation, ...Object.fromEntries(Object.entries(foundation).map(([key, item]) => [key, item.effective])) },
    conditionedVolume: savedVolume.state === 'unanswered' && volume.status === 'valid' && volume.unit === 'cu_ft'
      ? answered({ kind: 'exact' as const, value: volume.value, unit: 'cu_ft' as const }, {
        source: 'map_geometry', recordedAt: map.source.layoutUpdatedAt, reference: null,
      }) : savedVolume,
    conditionedArea: resolveArea(map.conditionedArea, job.building.conditionedArea, map.source).effective } }
}

export function normalizeReport(saved: AuditJob, map: MapMeasurements | null = null,
  floors: readonly { id: string; name: string }[] = [], settings: MeasurementSettings | null = null): ReportData {
  const job = replaceBuilding(saved, map)
  const inactive = new Set(collectObservations(job).filter(item => item.applicability === 'inapplicable').map(item => item.path))
  const duplicated = new Set<string>()
  for (const system of job.hvacSystems) {
    const prefix = `/hvacSystems/${encodeURIComponent(system.id)}`
    const separate = hasSeparateComponents(system)
    for (const field of Object.keys(system.identity) as (keyof typeof system.identity)[]) {
      const common = system.identity[field]
      const commonValue = valueOf<string | number>(common)
      for (const component of ['heating', 'cooling'] as const) {
        const path = `${prefix}/${component}/identity/${field}`
        if (commonValue !== undefined && commonValue === valueOf<string | number>(system[component].identity[field]) && !inactive.has(path)) {
          duplicated.add(separate ? `${prefix}/identity/${field}` : path)
        }
      }
    }
  }
  const floorNames = new Map(floors.map(floor => [floor.id, floor.name]))
  const references = new Map<string, string>()
  const indexRecords = (node: unknown, parent: string) => {
    if (Array.isArray(node)) {
      node.forEach((item, index) => {
        if (isObject(item) && typeof item.id === 'string') references.set(item.id, textValue(item.name) ||
          (parent === 'safety' && textValue(item.observation) ? displayCode(textValue(item.observation), 'observation', parent) :
            `${singular[parent] ?? reportLabel(parent)} ${index + 1}`))
        indexRecords(item, parent)
      })
    } else if (isObject(node) && typeof node.state !== 'string') {
      Object.entries(node).forEach(([key, child]) => indexRecords(child, key))
    }
  }
  for (const [, roots] of reportCoverage) for (const key of roots) indexRecords(job[key], key)
  const group = (title: string): ReportGroup => ({ title, lines: [], children: [] })
  const hasContent = (g: ReportGroup) => g.lines.length > 0 || g.children.length > 0
  const emptyDiagnostic = (node: Record<string, unknown>) => node.status === 'not_performed' &&
    node.stage === 'initial' && !Object.entries(node).some(([key, value]) =>
      isObject(value) && Boolean(display(value, key, '')) || key === 'leak' && value !== 'not_assessed' ||
      key === 'configuration' && typeof value === 'string' && value !== 'unknown')
  const addressParts = ['addressLine1', 'addressLine2', 'city', 'state', 'postalCode'] as const
  const walk = (node: Record<string, unknown>, path: string, parent: string, out: ReportGroup) => {
    if (parent === 'safety' && valueOf(node.present as AuditJob['testing']['safety'][number]['present']) !== true) return
    if (parent === 'safetyReviews' && node.status === 'not_reviewed') return
    if (emptyDiagnostic(node)) return
    for (const [key, child] of Object.entries(node)) {
      const childPath = `${path}/${key}`
      if (metadata.has(key) || alwaysHidden.has(childPath) || inactive.has(childPath) || duplicated.has(childPath) ||
          parent === 'property' && addressParts.some(part => part === key) && textValue(child) ||
          key === 'configuration' && child === 'unknown' ||
          key === 'leak' && child === 'not_assessed' ||
          parent === 'contextualNotes' && ['section', 'subsection', 'floorId'].includes(key) ||
          childPath === '/program/otherDescription' && valueOf(job.program.code) !== 'other' ||
          childPath === '/billAccess/gasUtilityOther' && valueOf(job.billAccess.gasUtility) !== 'other' ||
          childPath === '/billAccess/electricUtilityOther' && valueOf(job.billAccess.electricUtility) !== 'other') continue
      if (parent === 'hvacZones' && key === 'spaces' && Array.isArray(child)) {
        if (child.length) out.lines.push({ label: 'Assigned Home Layout spaces', text: String(child.length), path: childPath })
        continue
      }
      if (Array.isArray(child) && child.every(isObject)) {
        child.forEach((entry, index) => {
          const entryKey = typeof entry.id === 'string' ? encodeURIComponent(entry.id) : String(index)
          const named = typeof entry.id === 'string' ? references.get(entry.id) : undefined
          const contextTitle = key === 'contextualNotes' && typeof entry.section === 'string' && typeof entry.subsection === 'string'
            ? `${sections[entry.section]}: ${typeof entry.floorId === 'string' ? floorNames.get(entry.floorId) ?? 'Previously saved level' : reportLabel(entry.subsection)}`
            : undefined
          const record = group(contextTitle || (key === 'owners' ? undefined : named) || `${singular[key] ?? reportLabel(key)} ${index + 1}`)
          walk(entry, `${childPath}/${entryKey}`, key, record)
          if (key === 'blowerTests') {
            const calculation = blowerResult(job.testing.blowerTests[index])
            if (calculation?.ach50 !== null && calculation?.ach50 !== undefined) record.lines.push({
                label: 'Air changes per hour at 50 Pa', text: `${calculation.ach50.toFixed(2)} ACH (calculated; ${calculation.source} airflow)`,
              path: `${childPath}/${entryKey}/derivedAch50`,
            })
          }
          if (hasContent(record)) out.children.push(record)
        })
        continue
      }
      if (isObject(child) && typeof child.state !== 'string') {
        const nested = group(reportLabel(key))
        walk(child, childPath, key, nested)
        if (hasContent(nested)) out.children.push(nested)
        continue
      }
      const refKey = ['zoneId', 'hvacZoneId', 'equipmentId', 'loadGroupId', 'boilerId', 'concernId', 'targetEntityId', 'distributionId'].includes(key)
      const refList = ['distributionIds', 'hvacSystemIds', 'equipmentIds'].includes(key)
      const text = refKey && textValue(child) ? references.get(textValue(child)) ?? 'Related record unavailable' : refList && Array.isArray(child)
        ? child.map(id => typeof id === 'string' ? references.get(id) ?? 'Related record unavailable' : '').filter(Boolean).join(', ')
        : ['status', 'stage', 'leak', 'configuration', 'source', 'disposition'].includes(key) && typeof child === 'string'
          ? reportLabel(child) : display(child, key, parent)
      if (text && !(key === 'name' && text === out.title && parent !== 'owners')) {
        out.lines.push({ label: parent === 'owners' && key === 'name' ? 'Owner name' : reportLabel(key.replace(/Ids?$/, '')), text, path: childPath })
      }
    }
  }
  const groups = reportCoverage.flatMap(([title, roots]) => {
    const section = group(title)
    walk(Object.fromEntries(roots.map(key => [key, job[key]])), '', '', section)
    if (title === 'Building envelope' && (map || settings)) {
      const summary = group('Attic area and knee-wall measurements')
      const areas = { FLAT: map?.attic.netFlatArea, SLOPE: map?.attic.slopeArea, VAULT: map?.attic.vaultArea,
        'KNEE WALL': map?.kneeWall.surfaceArea } as const
      for (const [key, area] of Object.entries(areas)) {
        const override = settings?.overrides[key as keyof typeof areas] ?? { state: 'unanswered' }
        const effective = resolveArea(area ?? null, override, map?.source ?? null).effective
        const value = display(effective, 'area', '')
        if (value) summary.lines.push({ label: `${reportLabel(key.toLowerCase())} area`, text: value, path: `/measurements/${key}` })
      }
      if (hasContent(summary)) section.children.unshift(summary)
    }
    return hasContent(section) ? [section] : []
  })
  const address = textValue(job.property.addressLine1)
  const addressDetails = [textValue(job.property.addressLine2), [textValue(job.property.city),
    [textValue(job.property.state), textValue(job.property.postalCode)].filter(Boolean).join(' ')].filter(Boolean).join(', ')].filter(Boolean).join(' · ')
  const date = valueOf(job.auditMetadata.auditDate)
  const completion = job.review.localCompletion
  return { address, addressDetails, date, groups, recordTitles: references,
    status: completion?.basis === 'manual' ? 'Auditor-confirmed locally (without template verification)' : displayCode(job.status, 'status', '') }
}
