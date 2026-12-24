import type { AuditJob } from '../../domain/audit/model.ts'
import * as f from '../../domain/audit/fields.ts'
import * as s from '../../domain/audit/schema.ts'
import { catalogs as c, catalogSchema, type Option } from '../../domain/options/catalogs.ts'
import { buildingInputPresets } from '../../domain/options/inputPresets.ts'
import { binding, type BoundField, type FieldValue } from '../fields/bindings.ts'
import type { SubsectionTab } from '../SubsectionNavigation'
import type { BuildingMeasurementKey } from '../../measurements/BuildingMeasurements.ts'

export type BuildingSection = 'general' | 'configuration' | 'foundation' | 'systems'
export const buildingSections: readonly (SubsectionTab<BuildingSection> & { label: string })[] = [
  { id: 'general', navLabel: 'General', label: 'Building profile', icon: 'home' },
  { id: 'configuration', navLabel: 'Configuration', label: 'Home configuration', icon: 'zones' },
  { id: 'foundation', navLabel: 'Foundation', label: 'Foundation distribution', icon: 'foundation' },
  { id: 'systems', navLabel: 'Systems', label: 'Property systems', icon: 'settings' },
]
export type BuildingField = BoundField<BuildingSection> & { derivedKey?: BuildingMeasurementKey }
const derivedFields: Record<string, BuildingMeasurementKey> = {
  '/building/averageWallHeight': 'averageWallHeight', '/building/houseLength': 'houseLength', '/building/houseWidth': 'houseWidth',
  '/building/floorsAboveGrade': 'floorsAboveGrade',
  '/building/includesBasement': 'includesBasement', '/building/orientation': 'orientation',
  '/building/garageArea': 'garageArea', '/building/floorAboveGarageArea': 'floorAboveGarageArea', '/building/cantileverArea': 'cantileverArea',
  '/building/foundation/basement': 'foundation.basement', '/building/foundation/crawlspace': 'foundation.crawlspace',
  '/building/foundation/slab': 'foundation.slab', '/building/foundation/frame_floor': 'foundation.frame_floor',
  '/building/foundation/other': 'foundation.other',
}
function field<T extends FieldValue>(
  id: string, label: string, section: BuildingSection, kind: BuildingField['kind'], schema: s.Schema<f.Field<T>>,
  get: (job: AuditJob) => f.Field<T>, set: (job: AuditJob, value: f.Field<T>) => void,
  options?: readonly Option[],
): BuildingField {
  return { ...binding(id, label, section, kind, schema, get, set, options, 'building'), unknownChoice: true, buttonFirst: true,
    derivedKey: derivedFields[id],
    measurementFormat: kind === 'number' && !['/building/yearBuilt', '/building/solar/installedYear'].includes(id) ? 'decimal' : undefined,
    observationActions: Boolean(derivedFields[id]) || kind === 'boolean' || kind === 'number' && id !== '/building/yearBuilt' && id !== '/building/solar/installedYear',
    contextualStates: kind === 'boolean' ? undefined : ['not_observed', 'not_applicable'] }
}
const numberField = (key: 'yearBuilt' | 'floorsAboveGrade' | 'garageCapacity', label: string, section: BuildingSection): BuildingField =>
  field(`/building/${key}`, label, section, 'number', f.numberField,
    job => job.building[key], (job, value) => { job.building[key] = value })
export const primaryHomeTypes = c.homeTypes.filter(item => item.code === 'detached' || item.code === 'attached')
export const buildingFields: readonly BuildingField[] = [
  { ...field('/building/conditionedArea', 'Conditioned area', 'general', 'number', f.field(f.area),
    job => job.building.conditionedArea, (job, value) => { job.building.conditionedArea = value }), measurementUnit: 'sq_ft', unit: 'sq ft', measurementFormat: 'area' },
  { ...numberField('yearBuilt', 'Year built', 'general'), numericMode: 'numeric', yearPicker: true },
  ...(['averageWallHeight', 'houseLength', 'houseWidth'] as const).map((key, index): BuildingField => ({
    ...field(`/building/${key}`, ['Average wall height', 'House length', 'House width'][index], 'general', 'number', f.field(f.length),
      job => job.building[key], (job, value) => { job.building[key] = value }),
    measurementUnit: 'ft', unit: 'ft', presets: key === 'averageWallHeight' ? buildingInputPresets.wallHeight : undefined,
    measurementFormat: key === 'averageWallHeight' ? 'height' : 'length',
  })),
  { ...numberField('floorsAboveGrade', 'Floors above grade', 'general'), presets: buildingInputPresets.floorsAboveGrade },
  field('/building/includesBasement', 'Conditioned area includes basement', 'general', 'boolean', f.booleanField,
    job => job.building.includesBasement, (job, value) => { job.building.includesBasement = value }),
  // Single Family Detached, Single Family Attached or Unknown; attached homes then pick a more specific type.
  field('/building/homeType', 'Home type', 'configuration', 'option', f.field(catalogSchema(c.homeTypes)),
    job => job.building.homeType, (job, value) => { job.building.homeType = value }, primaryHomeTypes),
  field('/building/attachedType', 'Attached home type', 'configuration', 'option', f.field(catalogSchema(c.attachedTypes)),
    job => job.building.attachedType, (job, value) => { job.building.attachedType = value }, c.attachedTypes),
  ...(['left', 'right', 'front', 'rear'] as const).map((key): BuildingField => ({
    ...field(`/building/sharedWalls/${key}`, `${key[0].toUpperCase()}${key.slice(1)} shared wall`, 'configuration', 'number', f.numberField,
      job => job.building.sharedWalls[key], (job, value) => { job.building.sharedWalls[key] = value }), unit: '%', measurementFormat: 'percentage',
  })),
  { ...field('/building/orientation', 'Front orientation', 'configuration', 'option', f.field(catalogSchema(c.orientations)),
    job => job.building.orientation, (job, value) => { job.building.orientation = value }, c.orientations), compass: true },
  field('/building/floorAboveUnconditioned', 'Floor above garage / cantilever', 'configuration', 'option', f.field(catalogSchema(c.unconditionedFloorLocations)),
    job => job.building.floorAboveUnconditioned, (job, value) => { job.building.floorAboveUnconditioned = value }, c.unconditionedFloorLocations),
  field('/building/garagePresent', 'Garage present', 'configuration', 'boolean', f.booleanField,
    job => job.building.garagePresent, (job, value) => { job.building.garagePresent = value }),
  { ...numberField('garageCapacity', 'Garage capacity', 'configuration'), unit: 'cars', presets: buildingInputPresets.garageCapacity, customLabel: '3+ Cars / Other' },
  { ...field('/building/garageArea', 'Garage footprint area', 'configuration', 'number', f.field(f.area),
    job => job.building.garageArea, (job, value) => { job.building.garageArea = value }), measurementUnit: 'sq_ft', unit: 'sq ft', measurementFormat: 'area' },
  { ...field('/building/floorAboveGarageArea', 'Conditioned floor area above garage', 'configuration', 'number', f.field(f.area),
    job => job.building.floorAboveGarageArea, (job, value) => { job.building.floorAboveGarageArea = value }), measurementUnit: 'sq_ft', unit: 'sq ft', measurementFormat: 'area' },
  { ...field('/building/cantileverArea', 'Cantilever / overhang area', 'configuration', 'number', f.field(f.area),
    job => job.building.cantileverArea, (job, value) => { job.building.cantileverArea = value }), measurementUnit: 'sq_ft', unit: 'sq ft', measurementFormat: 'area' },
  ...(['basement', 'crawlspace', 'slab', 'frame_floor', 'other'] as const).map((key, index): BuildingField => ({
    ...field(`/building/foundation/${key}`, ['Basement', 'Crawlspace', 'Slab', 'Frame floor / manufactured', 'Other'][index],
      'foundation', 'number', f.numberField,       job => job.building.foundation[key], (job, value) => { job.building.foundation[key] = value }), unit: '%', measurementFormat: 'percentage',
  })),
  field('/building/foundation/otherDescription', 'Other foundation description', 'foundation', 'text', f.textField,
    job => job.building.foundation.otherDescription, (job, value) => { job.building.foundation.otherDescription = value }),
  field('/building/foundation/complete', 'Distribution fully accounted for', 'foundation', 'boolean', f.booleanField,
    job => job.building.foundation.complete, (job, value) => { job.building.foundation.complete = value }),
  field('/building/pool/present', 'Swimming pool', 'systems', 'boolean', f.booleanField,
    job => job.building.pool.present, (job, value) => { job.building.pool.present = value }),
  field('/building/pool/heated', 'Heated pool', 'systems', 'boolean', f.booleanField,
    job => job.building.pool.heated, (job, value) => { job.building.pool.heated = value }),
  { ...field('/building/pool/fuel', 'Pool heating fuel', 'systems', 'option', f.field(catalogSchema(c.fuels)),
    job => job.building.pool.fuel, (job, value) => { job.building.pool.fuel = value }, c.fuels), buttonFirst: false },
  field('/building/recessedLighting/present', 'Recessed lighting', 'systems', 'boolean', f.booleanField,
    job => job.building.recessedLighting.present, (job, value) => { job.building.recessedLighting.present = value }),
  { ...field('/building/recessedLighting/count', 'Total recessed lights', 'systems', 'number', f.numberField,
    job => job.building.recessedLighting.count, (job, value) => { job.building.recessedLighting.count = value }), unit: 'lights', numericMode: 'numeric', counterStep: 1 },
  field('/building/bathFans/present', 'Bath fans', 'systems', 'boolean', f.booleanField,
    job => job.building.bathFans.present, (job, value) => { job.building.bathFans.present = value }),
  { ...field('/building/bathFans/count', 'Total number of bath fans', 'systems', 'number', f.numberField,
    job => job.building.bathFans.count, (job, value) => { job.building.bathFans.count = value }), unit: 'fans', numericMode: 'numeric', counterStep: 1 },
  { ...field('/building/bathFans/improperCount', 'Bath fans needing proper venting and/or insulation', 'systems', 'number', f.numberField,
    job => job.building.bathFans.improperCount, (job, value) => { job.building.bathFans.improperCount = value }), unit: 'fans', numericMode: 'numeric', counterStep: 1 },
  field('/building/electricallyHeatedHotTub', 'Electrically heated hot tub', 'systems', 'boolean', f.booleanField,
    job => job.building.electricallyHeatedHotTub, (job, value) => { job.building.electricallyHeatedHotTub = value }),
  field('/building/solar/present', 'Existing solar PV', 'systems', 'boolean', f.booleanField,
    job => job.building.solar.present, (job, value) => { job.building.solar.present = value }),
  ...(['installedYear', 'panelCount'] as const).map((key): BuildingField => ({
    ...field(`/building/solar/${key}`, key === 'installedYear' ? 'Solar installation year' : 'Solar panel count', 'systems', 'number', f.numberField,
      job => job.building.solar[key], (job, value) => { job.building.solar[key] = value }), numericMode: 'numeric', yearPicker: key === 'installedYear',
      counterStep: key === 'panelCount' ? 1 : undefined, observationActions: key === 'panelCount',
  })),
  { ...field('/building/solar/size', 'Solar system size', 'systems', 'number', f.field(f.measurement(['kw'])),
    job => job.building.solar.size, (job, value) => { job.building.solar.size = value }), measurementUnit: 'kw', unit: 'kW' },
  field('/building/solar/orientation', 'Solar orientation', 'systems', 'option', f.field(catalogSchema(c.orientations)),
    job => job.building.solar.orientation, (job, value) => { job.building.solar.orientation = value }, c.orientations),
  { ...field('/building/solar/pitch', 'Solar roof slope / pitch', 'systems', 'number', f.field(f.measurement(['degrees', 'rise_per_12'])),
    job => job.building.solar.pitch, (job, value) => { job.building.solar.pitch = value }),
    measurementUnit: 'degrees', units: [{ code: 'degrees', label: 'Degrees' }, { code: 'rise_per_12', label: 'Rise per 12' }] },
  { ...field('/building/cooking/fuel', 'Cooking / oven fuel', 'systems', 'option', f.field(catalogSchema(c.fuels)),
    job => job.building.cooking.fuel, (job, value) => { job.building.cooking.fuel = value }, c.fuels), buttonFirst: false },
]
export const sharedHouseholdIds = ['/household/occupants', '/household/bedrooms', '/household/bathrooms'] as const
