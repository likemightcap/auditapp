import { AUDIT_SCHEMA_VERSION, parseAuditJob, type AuditJob } from "../domain/audit/model.ts";
import { AuditDataError, record } from "../domain/audit/schema.ts";
import { AuditRepositoryError } from "./AuditRepository.ts";

export const AUDIT_DATABASE_NAME = "audit-app-audit-records";
export const AUDIT_DATABASE_VERSION = 3;
export const AUDIT_JOB_STORE = "jobs";
export const AUDIT_LAYOUT_STORE = "layouts";
export const AUDIT_MEASUREMENT_STORE = "measurementSettings";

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
      input = { ...input, schemaVersion: AUDIT_SCHEMA_VERSION,
        building: { ...building, floorAboveGarageArea: { state: "unanswered" } } };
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
  if (oldVersion !== 0 && oldVersion !== 1 && oldVersion !== 2) {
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
  database.createObjectStore(AUDIT_MEASUREMENT_STORE, { keyPath: "jobId" });
}
