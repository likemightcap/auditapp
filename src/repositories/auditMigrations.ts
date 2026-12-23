import { AUDIT_SCHEMA_VERSION, parseAuditJob, type AuditJob } from "../domain/audit/model.ts";
import { AuditDataError, record } from "../domain/audit/schema.ts";
import { AuditRepositoryError } from "./AuditRepository.ts";

export const AUDIT_DATABASE_NAME = "audit-app-audit-records";
export const AUDIT_DATABASE_VERSION = 4;
export const AUDIT_JOB_STORE = "jobs";
export const AUDIT_LAYOUT_STORE = "layouts";
export const AUDIT_MEASUREMENT_STORE = "measurementSettings";
export const AUDIT_PHOTO_ASSET_STORE = "photoAssets";
export const AUDIT_PHOTO_ASSIGNMENT_STORE = "photoAssignments";

// Duplex, townhouse and 2-4 unit homes become Single Family Attached with a more specific attached type.
function splitHomeType(building: Record<string, unknown>) {
  const homeType = building.homeType;
  const empty = { state: "unanswered" };
  if (!homeType || typeof homeType !== "object") return { attachedType: empty };
  const field = homeType as { state?: unknown; value?: unknown };
  if (field.state === "answered" && typeof field.value === "string" &&
      ["duplex", "townhouse", "two_to_four_units"].includes(field.value)) {
    return { homeType: { ...field, value: "attached" }, attachedType: homeType };
  }
  return { attachedType: empty };
}

export function decodeAuditRecord(value: unknown): AuditJob {
  try {
    let input = record(value, "$");
    if (input.schemaVersion === 1) {
      const building = record(input.building, "$.building");
      if (Object.hasOwn(building, "garagePresent")) {
        throw new AuditDataError("$.building.garagePresent", "Unexpected field in legacy record");
      }
      input = { ...input, schemaVersion: 2,
        building: { ...building, garagePresent: { state: "unanswered" } } };
    }
    if (input.schemaVersion === 2) {
      const building = record(input.building, "$.building");
      if (Object.hasOwn(building, "floorAboveGarageArea")) {
        throw new AuditDataError("$.building.floorAboveGarageArea", "Unexpected field in legacy record");
      }
      input = { ...input, schemaVersion: 3,
        building: { ...building, floorAboveGarageArea: { state: "unanswered" } } };
    }
    if (input.schemaVersion === 3) {
      const envelope = record(input.envelope, "$.envelope");
      if (!Array.isArray(envelope.ceilings)) {
        throw new AuditDataError("$.envelope.ceilings", "Expected an array");
      }
      input = { ...input, schemaVersion: 4, envelope: {
        ...envelope, ceilings: envelope.ceilings.map((value, index) => {
          const ceiling = record(value, `$.envelope.ceilings[${index}]`);
          if (Object.hasOwn(ceiling, "kneeWallSubtype")) {
            throw new AuditDataError(`$.envelope.ceilings[${index}].kneeWallSubtype`, "Unexpected field in legacy record");
          }
          return { ...ceiling, kneeWallSubtype: { state: "unanswered" } };
        }),
      } };
    }
    if (input.schemaVersion === 4) {
      const envelope = record(input.envelope, "$.envelope");
      const migrateOpenings = (key: "windows" | "skylights" | "doors") => {
        const values = envelope[key];
        if (!Array.isArray(values)) throw new AuditDataError(`$.envelope.${key}`, "Expected an array");
        return values.map((value, index) => {
          const opening = record(value, `$.envelope.${key}[${index}]`);
          const additions = key === "doors"
            ? ["width", "height"] : ["location", "width", "height"];
          for (const field of additions) {
            if (Object.hasOwn(opening, field))
              throw new AuditDataError(`$.envelope.${key}[${index}].${field}`, "Unexpected field in legacy record");
          }
          return { ...opening, ...Object.fromEntries(additions.map(field => [field, { state: "unanswered" }])) };
        });
      };
      input = { ...input, schemaVersion: 5, envelope: { ...envelope,
        windows: migrateOpenings("windows"), skylights: migrateOpenings("skylights"),
        doors: migrateOpenings("doors") } };
    }
    if (input.schemaVersion === 5) {
      const envelope = record(input.envelope, "$.envelope");
      if (!Array.isArray(envelope.foundations)) {
        throw new AuditDataError("$.envelope.foundations", "Expected an array");
      }
      const empty = { state: "unanswered" };
      input = { ...input, schemaVersion: 6, envelope: {
        ...envelope, foundations: envelope.foundations.map((value, index) => {
          const foundation = record(value, `$.envelope.foundations[${index}]`);
          for (const key of ["basementConditioning", "crawlInsulationConfiguration", "slabInsulation"]) {
            if (Object.hasOwn(foundation, key)) throw new AuditDataError(
              `$.envelope.foundations[${index}].${key}`, "Unexpected field in legacy record");
          }
          if (!Array.isArray(foundation.assemblies)) throw new AuditDataError(
            `$.envelope.foundations[${index}].assemblies`, "Expected an array");
          return { ...foundation, basementConditioning: empty,
            crawlInsulationConfiguration: empty, slabInsulation: empty,
            assemblies: foundation.assemblies.map((entry, assemblyIndex) => {
              const assembly = record(entry, `$.envelope.foundations[${index}].assemblies[${assemblyIndex}]`);
              if (Object.hasOwn(assembly, "framing") || Object.hasOwn(assembly, "slabInsulationLocation")) {
                throw new AuditDataError(`$.envelope.foundations[${index}].assemblies[${assemblyIndex}]`,
                  "Unexpected field in legacy record");
              }
              return { ...assembly, framing: { nominalSize: empty, depth: empty, spacing: empty },
                slabInsulationLocation: empty };
            }),
          };
        }),
      } };
    }
    if (input.schemaVersion === 6) {
      const empty = { state: "unanswered" };
      const hvacSystems = input.hvacSystems;
      const distributionSystems = input.distributionSystems;
      const waterHeaters = input.waterHeaters;
      if (!Array.isArray(hvacSystems) || !Array.isArray(distributionSystems) || !Array.isArray(waterHeaters))
        throw new AuditDataError("$", "Expected mechanical equipment arrays");
      input = { ...input, schemaVersion: 7,
        hvacSystems: hvacSystems.map((entry, index) => {
          const system = record(entry, `$.hvacSystems[${index}]`);
          const heating = record(system.heating, `$.hvacSystems[${index}].heating`);
          const cooling = record(system.cooling, `$.hvacSystems[${index}].cooling`);
          const category = record(system.category, `$.hvacSystems[${index}].category`);
          const source = category.state === "answered" && category.value === "cooling_only"
            ? cooling.identity : heating.identity;
          return { ...system, identity: source, equipmentLocation: empty,
            condition: empty, marker: null,
            heating: { ...heating, inputCapacity: empty },
            cooling: { ...cooling, eer2: empty, ceer: empty } };
        }),
        distributionSystems: distributionSystems.map((entry, index) => {
          const system = record(entry, `$.distributionSystems[${index}]`);
          return { ...system, type: empty, material: empty, supplyLocations: [],
            returnLocations: [], insulation: [], supplyWidth: empty, supplyHeight: empty };
        }),
        waterHeaters: waterHeaters.map((entry, index) => {
          const heater = record(entry, `$.waterHeaters[${index}]`);
          return { ...heater, equipmentLocation: empty, condition: empty, marker: null,
            boilerId: empty, inputCapacity: empty, thermalEfficiency: empty,
            tankInsulation: [], pipeInsulation: [] };
        }),
      };
    }
    if (input.schemaVersion === 7) {
      const testing = record(input.testing, "$.testing");
      if (!Array.isArray(testing.safety) || !Array.isArray(testing.ventilation))
        throw new AuditDataError("$.testing", "Expected safety and ventilation arrays");
      const empty = { state: "unanswered" };
      input = { ...input, schemaVersion: 8, testing: { ...testing,
        safety: testing.safety.map((entry, index) => ({ ...record(entry, `$.testing.safety[${index}]`), details: null })),
        ventilation: testing.ventilation.map((entry, index) => ({
          ...record(entry, `$.testing.ventilation[${index}]`), category: empty, location: empty,
          operational: empty, rated: empty, termination: empty, scheduleNotes: empty, concernId: empty,
        })),
        safetyReviews: [], smokeAlarm: { state: "unanswered" }, coAlarm: { state: "unanswered" },
        radonMitigation: { state: "unanswered" },
        blowerTests: [], pressures: [], screening: [], zoneAssessments: [], combustionAppliances: [], combustionTests: [],
        ductTests: [],
      } };
    }
    if (input.schemaVersion === 8) {
      const billAccess = record(input.billAccess, "$.billAccess");
      input = { ...input, schemaVersion: 9, billAccess: {
        ...billAccess,
        gasUtility: Object.hasOwn(billAccess, "gasUtility")
          ? billAccess.gasUtility
          : { state: "unanswered" },
        electricUtility: Object.hasOwn(billAccess, "electricUtility")
          ? billAccess.electricUtility
          : { state: "unanswered" },
      } };
    }
    if (input.schemaVersion === 9) {
      const billAccess = record(input.billAccess, "$.billAccess");
      input = { ...input, schemaVersion: 10, billAccess: {
        ...billAccess,
        gasUtilityOther: Object.hasOwn(billAccess, "gasUtilityOther") ? billAccess.gasUtilityOther : { state: "unanswered" },
        electricUtilityOther: Object.hasOwn(billAccess, "electricUtilityOther") ? billAccess.electricUtilityOther : { state: "unanswered" },
      } };
    }
    if (input.schemaVersion === 10) {
      input = { contextualNotes: [], ...input, schemaVersion: 11 };
    }
    if (input.schemaVersion === 11) {
      input = { ...input, schemaVersion: 12, review: { ...record(input.review, "$.review"), localCompletion: null } };
    }
    if (input.schemaVersion === 12) {
      const building = record(input.building, "$.building");
      const empty = { state: "unanswered" };
      input = { ...input, schemaVersion: 13, building: { cantileverArea: empty,
        recessedLighting: { present: empty, count: empty }, ...building } };
    }
    if (input.schemaVersion === 13) {
      const hvacSystems = input.hvacSystems;
      if (!Array.isArray(hvacSystems)) throw new AuditDataError("$.hvacSystems", "Expected an array");
      const empty = { state: "unanswered" };
      // Existing equipment stays unzoned (with its saved load shares) until the auditor assigns a zone.
      input = { ...input, schemaVersion: 14, hvacZones: [],
        hvacSystems: hvacSystems.map((entry, index) => ({ hvacZoneId: empty, zoneHeatingSharePercent: empty,
          zoneCoolingSharePercent: empty, ...record(entry, `$.hvacSystems[${index}]`) })) };
    }
    if (input.schemaVersion === 14) {
      const metadata = record(input.auditMetadata, "$.auditMetadata");
      const building = record(input.building, "$.building");
      const empty = { state: "unanswered" };
      const { resultsDate: _results, jobType: _type, ...kept } = metadata;
      const envelope = record(input.envelope, "$.envelope");
      const withSource = (key: "windows" | "skylights" | "doors") => {
        const values = envelope[key];
        if (!Array.isArray(values)) throw new AuditDataError(`$.envelope.${key}`, "Expected an array");
        return values.map((value, index) => {
          const opening = record(value, `$.envelope.${key}[${index}]`);
          if (Object.hasOwn(opening, "layoutSource")) throw new AuditDataError(`$.envelope.${key}[${index}].layoutSource`, "Unexpected field in legacy record");
          return { ...opening, layoutSource: empty };
        });
      };
      // Results date and job type are retired; the job template starts unanswered until templates are managed.
      input = { ...input, schemaVersion: 15,
        auditMetadata: { ...kept, jobTemplate: empty },
        envelope: { ...envelope, windows: withSource("windows"), skylights: withSource("skylights"), doors: withSource("doors") },
        building: { bathFans: { present: empty, count: empty, improperCount: empty },
          ...building, ...splitHomeType(building) } };
    }
    if (input.schemaVersion === 15) {
      const envelope = record(input.envelope, "$.envelope");
      const list = (value: unknown, path: string) => {
        if (!Array.isArray(value)) throw new AuditDataError(path, "Expected an array");
        return value;
      };
      const framed = (value: unknown, path: string) => {
        const assembly = record(value, path);
        const framing = record(assembly.framing, `${path}.framing`);
        if (Object.hasOwn(framing, "type")) throw new AuditDataError(`${path}.framing.type`, "Unexpected field in legacy record");
        return { ...assembly, framing: { type: { state: "unanswered" }, ...framing } };
      };
      const assemblies = (key: "ceilings" | "walls" | "floors") =>
        list(envelope[key], `$.envelope.${key}`).map((value, index) => framed(value, `$.envelope.${key}[${index}]`));
      input = { ...input, schemaVersion: 16, envelope: { ...envelope,
        ceilings: assemblies("ceilings"), walls: assemblies("walls"), floors: assemblies("floors"),
        foundations: list(envelope.foundations, "$.envelope.foundations").map((value, index) => {
          const path = `$.envelope.foundations[${index}]`, foundation = record(value, path);
          return { ...foundation, assemblies: list(foundation.assemblies, `${path}.assemblies`)
            .map((item, part) => framed(item, `${path}.assemblies[${part}]`)) };
        }) } };
    }
    if (input.schemaVersion !== AUDIT_SCHEMA_VERSION) {
      throw new AuditRepositoryError("unsupported_schema",
        `Unsupported audit record schema ${String(input.schemaVersion)}; original data has not been changed.`);
    }
    return parseAuditJob(input);
  } catch (error) {
    if (error instanceof AuditRepositoryError) throw error;
    if (error instanceof AuditDataError) {
      throw new AuditRepositoryError("invalid_data", "Invalid audit record; original data has not been changed.", error);
    }
    throw error;
  }
}

export function upgradeAuditDatabase(database: IDBDatabase, oldVersion: number): void {
  if (oldVersion !== 0 && oldVersion !== 1 && oldVersion !== 2 && oldVersion !== 3) {
    throw new AuditRepositoryError("unsupported_schema",
      `No approved migration from database version ${oldVersion}.`);
  }
  if (oldVersion === 0) {
    const jobs = database.createObjectStore(AUDIT_JOB_STORE, { keyPath: "id" });
    jobs.createIndex("updatedAt", "updatedAt");
    jobs.createIndex("status", "status");
  }
  if (oldVersion < 2) {
    const layouts = database.createObjectStore(AUDIT_LAYOUT_STORE, { keyPath: "id" });
    layouts.createIndex("jobId", "jobId", { unique: true });
  }
  if (oldVersion < 3) database.createObjectStore(AUDIT_MEASUREMENT_STORE, { keyPath: "jobId" });
  const assets = database.createObjectStore(AUDIT_PHOTO_ASSET_STORE, { keyPath: "asset.id" });
  assets.createIndex("jobId", "asset.jobId");
  const assignments = database.createObjectStore(AUDIT_PHOTO_ASSIGNMENT_STORE, { keyPath: "id" });
  assignments.createIndex("jobId", "jobId");
  assignments.createIndex("section", ["jobId", "section"]);
  assignments.createIndex("assetId", "assetId");
}
