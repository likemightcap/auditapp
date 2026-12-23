import * as s from "./schema.ts";
import * as f from "./fields.ts";
import { catalogs as c, catalogSchema, ductLeakageAssumptions, electricUtilities, gasUtilities, utilityProviderSchema } from "../options/catalogs.ts";

export const AUDIT_SCHEMA_VERSION = 16;
export const attachmentSections = ['job', 'building', 'envelope', 'hvac-dhw', 'testing', 'layout'] as const;
export type AttachmentSection = typeof attachmentSections[number];
const t = f.textField;
const n = f.numberField;
const b = f.booleanField;
const option = <const C extends readonly { code: string; label: string; source: "master_specification" | "pdf" | "application" }[]>(catalog: C) =>
  f.field(catalogSchema(catalog));
const measured = f.field;
const idReference = f.field(s.identifier);
const notes = { notes: t };
const entity = { id: s.identifier };

const equipmentIdentity = s.object({
  manufacturer: t, model: t, serialNumber: t, modelYear: n, approximateAgeYears: n,
});
const dimensions = s.object({
  height: measured(f.length), width: measured(f.length), depth: measured(f.length),
});
export const insulationSchema = s.object({
  ...entity, material: option(c.insulationTypes), thickness: measured(f.measurement(["in"])),
  rValue: measured(f.measurement(["r_value"])), condition: t, coveragePercent: n, ...notes,
});
const framing = s.object({ type: option(c.framingTypes), nominalSize: option(c.framingSizes), depth: measured(f.length), spacing: measured(f.measurement(["in"])) });
const assembly = {
  ...entity, location: option(c.assemblyLocations), locationDescription: t,
  area: measured(f.area), framing, insulation: s.array(insulationSchema), ...notes,
};
export const ceilingSchema = s.object({
  ...assembly, type: option(c.ceilingTypes), atticId: idReference,
  kneeWallSubtype: f.field(s.choice(["flat", "vertical"])),
});
export const atticSchema = s.object({
  ...entity, name: t, access: option(c.accessStates), ...notes,
});
export const atticEntranceSchema = s.object({
  ...entity, atticId: idReference, type: option(c.entranceTypes), location: t,
  width: measured(f.length), length: measured(f.length), approximateSizeDescription: t,
  insulated: b, sealed: b, ...notes,
});
export const wallSchema = s.object({
  ...assembly, system: option(c.wallSystems),
  construction: option(c.wallConstruction), siding: option(c.sidingTypes),
  adjoiningSpace: t, continuousInsulation: s.array(insulationSchema),
});
// `layoutSource` names the Home Layout group (for example "double/vinyl") that owns a record's type and count;
// unanswered means the auditor entered the record by hand.
export const windowSchema = s.object({
  ...entity, layoutSource: t, location: t, width: measured(f.length), height: measured(f.length),
  glazing: option(c.glazingTypes), frame: option(c.frameTypes), count: n,
  area: measured(f.area), orientation: option(c.orientations), overhangDepth: measured(f.length),
  uFactor: measured(f.measurement(["btu_per_hour_sq_ft_deg_f"])), shgc: measured(f.ratio), ...notes,
});
export const doorSchema = s.object({
  ...entity, layoutSource: t, width: measured(f.length), height: measured(f.length),
  type: option(c.doorTypes), glassCoverage: option(c.glassCoverage),
  count: n, area: measured(f.area), orientation: option(c.orientations), location: t, ...notes,
});
export const floorSchema = s.object({
  ...assembly, type: option(c.floorTypes),
  foundationId: idReference,
});
export const foundationSchema = s.object({
  ...entity, type: option(c.foundationTypes), location: t, area: measured(f.area),
  wallLength: measured(f.length), wallHeight: measured(f.length),
  conditioning: option(c.conditioning), crawlCondition: option(c.crawlConditions),
  basementConditioning: option(c.basementConditioningModes),
  crawlInsulationConfiguration: option(c.crawlInsulationConfigurations),
  slabInsulation: f.field(s.choice(["insulated", "uninsulated"])),
  access: option(c.accessStates),
  wallCondition: option(c.basementWallConditions),
  assemblies: s.array(s.object({
    ...entity, type: option(c.foundationAssemblyTypes),
    linearLength: measured(f.length), floorArea: measured(f.area), framing,
    slabInsulationLocation: t, insulation: s.array(insulationSchema), ...notes,
  })), ...notes,
});

export const loadGroupSchema = s.object({
  ...entity, name: t, heatingSystemsComplete: b, coolingSystemsComplete: b,
});
// One numbered HVAC zone shared by the HVAC section and Home Layout. The zone number is its
// position in `hvacZones`; spaces reference conditioned Home Layout rectangles without copying geometry.
export const hvacZoneSchema = s.object({
  ...entity,
  spaces: s.array(s.object({ floorId: s.identifier, objectId: s.identifier })),
  // Manual allocations of the whole-home load; unanswered means the Home Layout estimate applies.
  heatingLoadPercent: n, coolingLoadPercent: n, ...notes,
});
export const hvacSchema = s.object({
  ...entity, name: t, zone: t, hvacZoneId: idReference,
  // Share of the zone's load, needed only when several systems serve the same zone and mode.
  zoneHeatingSharePercent: n, zoneCoolingSharePercent: n, location: option(c.locations), category: option(c.equipmentCategories),
  equipmentLocation: option(c.mechanicalLocations), identity: equipmentIdentity,
  condition: option(c.equipmentConditions),
  marker: s.nullable(s.object({ layoutId: s.identifier, floorId: s.identifier,
    objectId: s.identifier, type: s.choice(["heater", "condenser"]) })),
  type: option(c.equipmentTypes), flow: option(c.flowDirections), loadGroupId: idReference,
  heatingLoadPercent: n, coolingLoadPercent: n, zoneArea: measured(f.area),
  distributionIds: s.array(s.identifier),
  heating: s.object({
    fuel: option(c.fuels), identity: equipmentIdentity, outputCapacity: measured(f.capacity),
    inputCapacity: measured(f.capacity),
    condensing: b, venting: option(c.ventingTypes), afue: measured(f.percent),
    hspf: measured(f.measurement(["btu_per_wh"])), hspf2: measured(f.measurement(["btu_per_wh"])),
    cop: measured(f.ratio),
  }),
  cooling: s.object({
    identity: equipmentIdentity, capacity: measured(f.capacity),
    seer: measured(f.measurement(["btu_per_wh"])), seer2: measured(f.measurement(["btu_per_wh"])),
    eer: measured(f.measurement(["btu_per_wh"])), eer2: measured(f.measurement(["btu_per_wh"])),
    ceer: measured(f.measurement(["btu_per_wh"])),
  }),
  components: s.array(s.object({
    ...entity, role: option(c.componentRoles),
    identity: equipmentIdentity, fuel: option(c.fuels), dimensions, ...notes,
  })),
  dimensions, filterWidth: measured(f.length), ...notes,
});

export const distributionSchema = s.object({
  ...entity, name: t,
  type: option(c.distributionTypes), material: option(c.ductMaterials),
  supplyLocations: s.array(s.object({
    ...entity, location: option(c.locations), conditioning: option(c.conditioning), percent: n,
  })),
  returnLocations: s.array(s.object({
    ...entity, location: option(c.locations), conditioning: option(c.conditioning), percent: n,
  })),
  insulation: s.array(insulationSchema),
  supplyWidth: measured(f.length), supplyHeight: measured(f.length),
  distributionBasis: option(c.distributionBases),
  locations: s.array(s.object({
    ...entity, location: option(c.locations), conditioning: option(c.conditioning), percent: n,
  })),
  locationsComplete: b,
  leakage: s.object({
    method: option(c.leakageMethods),
    assumption: f.field(s.choice([
      ductLeakageAssumptions[0].code, ductLeakageAssumptions[1].code,
      ductLeakageAssumptions[2].code, ductLeakageAssumptions[3].code,
    ])),
    flow: measured(f.airflow), pressure: measured(f.measurement(["pa"])),
    context: option(c.leakageContexts), testMethod: t,
  }),
  insulationType: option(c.ductInsulationTypes),
  insulationRValue: measured(f.measurement(["r_value"])), zoneArea: measured(f.area),
  evidence: s.array(s.object({ ...entity, requirement: t, attachmentReference: idReference, ...notes })),
  ...notes,
});

export const waterHeaterSchema = s.object({
  ...entity, name: t, zone: t, type: option(c.waterHeaterTypes), fuel: option(c.fuels),
  equipmentLocation: option(c.mechanicalLocations), condition: option(c.equipmentConditions),
  marker: s.nullable(s.object({ layoutId: s.identifier, floorId: s.identifier,
    objectId: s.identifier, type: s.literal("dhw") })),
  boilerId: idReference, inputCapacity: measured(f.capacity), thermalEfficiency: measured(f.percent),
  tankInsulation: s.array(insulationSchema), pipeInsulation: s.array(insulationSchema),
  location: option(c.locations), venting: option(c.ventingTypes), identity: equipmentIdentity,
  hasStorageTank: b, tankCapacity: measured(f.measurement(["us_gallons"])),
  ef: measured(f.ratio), uef: measured(f.ratio), dimensions,
  heightClearance: measured(f.length), ...notes,
});
export const improvementSchema = s.object({
  ...entity, targetEntityId: idReference, description: t,
  waterHeaterReplacement: option(c.replacements), proposedInsulation: s.array(insulationSchema),
  proposedEquipment: s.nullable(s.object({ typeDescription: t, identity: equipmentIdentity, dimensions })),
  heatPumpSpaceLength: measured(f.length), heatPumpSpaceWidth: measured(f.length), ...notes,
});
export const ventilationSchema = s.object({
  ...entity, type: option(c.ventilationTypes), schedule: option(c.operatingSchedules),
  airflow: measured(f.airflow), fanPower: measured(f.measurement(["watts"])),
  cycleFrequency: measured(f.measurement(["hours"])), cycleDuration: measured(f.measurement(["hours"])),
  sensibleRecoveryEfficiency: measured(f.percent), totalRecoveryEfficiency: measured(f.percent), ...notes,
  category: t, location: t, operational: t, rated: f.field(f.airflow),
  termination: t, scheduleNotes: t, concernId: idReference,
});
export const cazSchema = s.object({
  ...entity, name: t, equipmentIds: s.array(s.identifier), ambientCo: measured(f.measurement(["ppm"])),
  testingStatus: option(c.cazTestingStates),
  testStandard: t, ...notes,
});
export const safetySchema = s.object({
  ...entity, observation: option(c.safetyObservations), present: b, count: n, ...notes,
  details: s.nullable(s.object({
    source: s.choice(["suspected", "visual", "occupant", "documented"]),
    location: t, disposition: s.choice(["documented", "follow_up", "immediate", "testing_stopped"]),
    relatedRecord: t, createdAt: s.timestamp, updatedAt: s.timestamp,
    evidenceIds: s.array(s.identifier),
  })),
});
export const safetyReviewSchema = s.object({
  category: s.identifier, status: s.choice(["not_reviewed", "none_observed", "not_inspected"]),
});
const testFields = {
  ...entity, ...notes, date: f.field(s.date), method: t, reason: t,
  status: s.choice(["not_performed", "performed", "not_applicable", "deferred", "unable"]),
  stage: s.choice(["initial", "post_work", "additional"]),
};
const pa = f.field(f.measurement(["pa"]));
const ppm = f.field(f.measurement(["ppm"]));
const cfm = f.field(f.airflow);
export const blowerTestSchema = s.object({
  ...testFields, pressure: pa, airflow: cfm, normalizedCfm50: cfm, normalizationReference: t,
  area: f.field(f.area), volume: f.field(f.volume), baseline: pa, fanConfiguration: t, targetCfm50: cfm,
});
export const pressureObservationSchema = s.object({
  ...entity, location: t, reference: t, pressure: pa, conditions: t, ...notes,
});
export const screeningSchema = s.object({
  ...testFields, location: t, conditions: t, ambientCo: ppm,
  leak: s.choice(["not_assessed", "not_detected", "suspected", "detected"]),
  fuelReading: f.field(f.measurement(["ppm", "percent_lel", "percent_volume"])),
  disposition: t, concernId: idReference,
});
export const zoneAssessmentSchema = s.object({
  ...testFields, zoneId: idReference, naturalPressure: pa, configuredPressure: pa, baseline: pa,
  length: f.field(f.length), width: f.field(f.length), height: f.field(f.length), configuration: t, rawDimension: t,
});
export const combustionApplianceSchema = s.object({
  ...entity, zoneId: idReference, name: t, fuel: option(c.fuels), ...notes,
});
export const combustionTestSchema = s.object({
  ...testFields, zoneId: idReference, equipmentId: idReference,
  configuration: s.choice(["unknown", "draft_hood", "fan_assisted", "sealed", "unvented", "oven", "other"]),
  operating: t, venting: t, combustionAir: t, spillage: t,
  spillageDuration: f.field(f.measurement(["seconds"])), draft: pa,
  measuredCo: ppm, airFreeCo: ppm, oxygen: f.field(f.percent), stackTemperature: f.field(f.temperature),
  efficiency: f.field(f.percent), disposition: t, concernId: idReference,
});
export const ductTestSchema = s.object({
  ...testFields, distributionId: idReference, pressure: pa, total: cfm, outside: cfm,
  normalizedTotal: cfm, normalizedOutside: cfm, normalizationReference: t, visualLeakage: t,
});
export const utilitySchema = s.object({
  ...entity, fuel: option(c.fuels), provider: t, accountReference: t, mode: option(c.billModes),
  simple: s.object({
    summerElectricHigh: measured(f.measurement(["usd"])), electricLow: measured(f.measurement(["usd"])),
    winterElectricHigh: measured(f.measurement(["usd"])), winterGasHigh: measured(f.measurement(["usd"])),
    gasLow: measured(f.measurement(["usd"])), billingYear: n, budgetPlanPayments: b,
  }),
  periods: s.array(s.object({
    ...entity, startDate: f.field(s.date), endDate: f.field(s.date),
    kind: option(c.billingPeriodKinds),
    usage: measured(f.measurement(["kwh", "therms", "ccf", "mcf", "us_gallons", "cords", "tons", "pounds"])),
    cost: measured(f.measurement(["usd"])), importedReference: t,
  })), ...notes,
});
export const thermostatSchema = s.object({
  ...entity, type: option(c.thermostatTypes), zone: t, hvacSystemIds: s.array(s.identifier),
  heating: measured(f.temperature), cooling: measured(f.temperature), advancedSchedule: b,
  schedules: s.array(s.object({
    ...entity, mode: option(c.thermostatModes),
    period: option(c.thermostatPeriods),
    setpoint: measured(f.temperature),
  })),
});
const syncMetadata = s.object({
  status: s.choice(["not_connected", "pending", "synced", "conflict", "failed"]),
  lastSyncedAt: s.nullable(s.timestamp), lastError: s.nullable(s.text),
});
const externalMapping = s.object({
  ...entity, platform: s.choice(["servicetitan", "snuggpro"]), environment: s.identifier,
  scopeId: s.identifier, localEntityId: s.identifier, externalEntityType: s.identifier, externalId: s.identifier,
});

export const auditJobSchema = s.object({
  id: s.identifier, schemaVersion: s.literal(AUDIT_SCHEMA_VERSION), revision: s.revision,
  createdAt: s.timestamp, updatedAt: s.timestamp, status: catalogSchema(c.jobStatuses),
  customer: s.object({
    owners: s.array(s.object({ ...entity, name: t })),
    contacts: s.array(s.object({
      ...entity, kind: option(c.contactKinds), value: t, primary: b, name: t,
    })),
    billToName: t,
  }),
  property: s.object({ addressLine1: t, addressLine2: t, city: t, state: t, postalCode: t }),
  auditMetadata: s.object({
    auditor: t, auditDate: f.field(s.date),
    jobTemplate: option(c.jobTemplates), stage: option(c.jobStages),
  }),
  program: s.object({ code: option(c.programs), otherDescription: t }),
  household: s.object({ yearsOwned: n, occupants: n, bedrooms: n, bathrooms: n, hoa: b }),
  billAccess: s.object({
    availability: option(c.billAvailability),
    retrievalMethod: option(c.retrievalMethods),
    gasUtility: f.field(utilityProviderSchema(gasUtilities)),
    electricUtility: f.field(utilityProviderSchema(electricUtilities)),
    gasUtilityOther: t,
    electricUtilityOther: t,
  }),
  concerns: f.field(s.array(catalogSchema(c.concerns))),
  notes: s.object({ general: t, mechanical: t, weatherization: t }),
  contextualNotes: s.array(s.object({
    ...entity, section: s.choice(attachmentSections), subsection: s.identifier,
    floorId: s.nullable(s.identifier), text: t, createdAt: s.timestamp,
  })),
  building: s.object({
    yearBuilt: n, majorRenovationYear: n, atticAirSealingYear: n,
    conditionedArea: measured(f.area), includesBasement: b, averageWallHeight: measured(f.length),
    houseLength: measured(f.length), houseWidth: measured(f.length), floorsAboveGrade: n,
    homeType: option(c.homeTypes), attachedType: option(c.attachedTypes), sharedWalls: s.object({ left: n, right: n, front: n, rear: n }),
    orientation: option(c.orientations), conditionedVolume: measured(f.volume),
    foundation: s.object({
      complete: b, basement: n, crawlspace: n, slab: n, frame_floor: n, other: n, otherDescription: t,
    }),
    floorAboveUnconditioned: option(c.unconditionedFloorLocations),
    garagePresent: b, garageCapacity: n, garageArea: measured(f.area),
    floorAboveGarageArea: measured(f.area),
    cantileverArea: measured(f.area),
    recessedLighting: s.object({ present: b, count: n }),
    // Improperly vented fans drive the Improper Exhaust Termination safety finding.
    bathFans: s.object({ present: b, count: n, improperCount: n }),
    pool: s.object({ present: b, heated: b, fuel: option(c.fuels) }),
    electricallyHeatedHotTub: b,
    solar: s.object({
      present: b, installedYear: n, size: measured(f.measurement(["kw"])),
      panelCount: n, orientation: option(c.orientations),
      pitch: measured(f.measurement(["degrees", "rise_per_12"])), ...notes,
    }),
    cooking: s.object({
      fuel: option(c.fuels), suspectedFuelLeak: b,
      leakTestState: option(c.leakTestStates), ...notes,
    }),
  }),
  envelope: s.object({
    scope: s.object({ attics: b, walls: b, windows: b, skylights: b, doors: b, floors: b }),
    atticCount: n, finalAtticStorageArea: measured(f.area),
    attics: s.array(atticSchema), ceilings: s.array(ceilingSchema),
    entrances: s.array(atticEntranceSchema), walls: s.array(wallSchema),
    windows: s.array(windowSchema), skylights: s.array(windowSchema),
    doors: s.array(doorSchema), floors: s.array(floorSchema), foundations: s.array(foundationSchema),
  }),
  equipmentScope: s.object({ hvac: b, waterHeaters: b }),
  loadGroups: s.array(loadGroupSchema), hvacZones: s.array(hvacZoneSchema), hvacSystems: s.array(hvacSchema),
  distributionSystems: s.array(distributionSchema), waterHeaters: s.array(waterHeaterSchema),
  improvements: s.array(improvementSchema),
  testing: s.object({
    airLeakage: s.object({
      performed: b, cfm50: measured(f.airflow), pressure: measured(f.measurement(["pa"])),
      ach50: measured(f.measurement(["air_changes_per_hour"])), testMethod: t,
      windZone: t, shielding: option(c.shieldingTypes), nFactor: n, ...notes,
    }),
    ventilationPresent: b, ventilation: s.array(ventilationSchema),
    cazStatus: option(c.cazTestingStates),
    livingSpaceCo: measured(f.measurement(["ppm"])), caz: s.array(cazSchema),
    safety: s.array(safetySchema),
    safetyReviews: s.array(safetyReviewSchema),
    smokeAlarm: t, coAlarm: t, radonMitigation: t,
    blowerTests: s.array(blowerTestSchema), pressures: s.array(pressureObservationSchema),
    screening: s.array(screeningSchema), zoneAssessments: s.array(zoneAssessmentSchema),
    combustionAppliances: s.array(combustionApplianceSchema),
    combustionTests: s.array(combustionTestSchema), ductTests: s.array(ductTestSchema),
  }),
  utilityScope: b, thermostatScope: b,
  utilities: s.array(utilitySchema), thermostats: s.array(thermostatSchema),
  unresolvedObservations: s.array(s.object({
    ...entity, sourceLabel: t, sourcePage: n, rawObservation: t, unitDescription: t, decisionReference: t,
  })),
  layoutReference: s.object({
    state: s.choice(["unassociated", "associated"]), snapshotId: s.nullable(s.identifier),
    originalProjectId: s.nullable(s.identifier),
  }),
  integrations: s.object({
    servicetitan: s.object({
      environment: s.nullable(s.identifier), tenantId: s.nullable(s.identifier),
      customerId: s.nullable(s.identifier), locationId: s.nullable(s.identifier),
      jobId: s.nullable(s.identifier), appointmentId: s.nullable(s.identifier),
      projectId: s.nullable(s.identifier), sync: syncMetadata,
    }),
    snuggpro: s.object({
      environment: s.nullable(s.identifier), companyId: s.nullable(s.identifier),
      accountId: s.nullable(s.identifier), programId: s.nullable(s.identifier),
      jobId: s.nullable(s.identifier), altId: s.nullable(s.text), stageId: s.nullable(s.text), sync: syncMetadata,
    }),
    entityMappings: s.array(externalMapping),
  }),
  review: s.object({
    profileId: s.nullable(s.identifier), profileVersion: s.nullable(s.revision),
    localCompletion: s.nullable(s.object({
      at: s.timestamp, basis: s.choice(["policy", "manual"]),
    })),
    acknowledgements: s.array(s.object({
      ...entity, ruleId: s.identifier, entityId: s.nullable(s.identifier),
      acknowledgedAt: s.timestamp, note: s.text,
    })),
  }),
});

export type AuditJob = s.Infer<typeof auditJobSchema>;
export type HvacSystem = s.Infer<typeof hvacSchema>;
export type WaterHeater = s.Infer<typeof waterHeaterSchema>;
export type DistributionSystem = s.Infer<typeof distributionSchema>;
export type HvacZone = s.Infer<typeof hvacZoneSchema>;

export function createAuditJob(): AuditJob {
  const job = auditJobSchema.create();
  job.updatedAt = job.createdAt;
  return job;
}

export function parseAuditJob(value: unknown): AuditJob {
  const job = auditJobSchema.parse(value);
  const ids = new Set<string>();
  function visit(value: unknown, path: string): void {
    if (!value || typeof value !== "object") return;
    if (Array.isArray(value)) {
      value.forEach((item: unknown, index) => visit(item, `${path}[${index}]`));
      return;
    }
    const obj = s.record(value, path);
    if (typeof obj.id === "string") {
      if (ids.has(obj.id)) throw new s.AuditDataError(`${path}.id`, "Duplicate entity identifier");
      ids.add(obj.id);
    }
    for (const [key, item] of Object.entries(obj)) visit(item, `${path}.${key}`);
  }
  visit(job, "$");
  const distributions = new Set(job.distributionSystems.map(item => item.id));
  for (const system of job.hvacSystems) {
    for (const id of system.distributionIds) {
      if (!distributions.has(id)) throw new s.AuditDataError("$.hvacSystems.distributionIds", "Missing distribution system");
    }
  }
  const zones = new Set(job.hvacZones.map(item => item.id));
  for (const system of job.hvacSystems) {
    const zone = f.valueOf(system.hvacZoneId);
    if (zone && !zones.has(zone)) throw new s.AuditDataError("$.hvacSystems.hvacZoneId", "Missing HVAC zone");
  }
  for (const zone of job.hvacZones) {
    const spaces = new Set<string>();
    for (const space of zone.spaces) {
      const key = `${space.floorId}/${space.objectId}`;
      if (spaces.has(key)) throw new s.AuditDataError("$.hvacZones.spaces", "A Home Layout space is listed twice in one HVAC zone");
      spaces.add(key);
    }
  }
  const hvacIds = new Set(job.hvacSystems.map(item => item.id));
  for (const heater of job.waterHeaters) {
    const boiler = f.valueOf(heater.boilerId);
    if (boiler && (!hvacIds.has(boiler) ||
      f.valueOf(job.hvacSystems.find(item => item.id === boiler)!.type) !== "boiler")) {
      throw new s.AuditDataError("$.waterHeaters.boilerId", "Missing boiler equipment");
    }
  }
  if (job.updatedAt < job.createdAt) throw new s.AuditDataError("$.updatedAt", "Predates creation");
  return job;
}
