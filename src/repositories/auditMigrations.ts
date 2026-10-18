import { AUDIT_SCHEMA_VERSION, parseAuditJob, type AuditJob } from "../domain/audit/model.ts";
import { AuditDataError, record } from "../domain/audit/schema.ts";
import { AuditRepositoryError } from "./AuditRepository.ts";

export const AUDIT_DATABASE_NAME = "audit-app-audit-records";
export const AUDIT_DATABASE_VERSION = 1;
export const AUDIT_JOB_STORE = "jobs";

export function decodeAuditRecord(value: unknown): AuditJob {
  try {
    const input = record(value, "$");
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
  if (oldVersion !== 0) {
    throw new AuditRepositoryError("unsupported_schema",
      `No approved migration from database version ${oldVersion}.`);
  }
  const jobs = database.createObjectStore(AUDIT_JOB_STORE, { keyPath: "id" });
  jobs.createIndex("updatedAt", "updatedAt");
  jobs.createIndex("status", "status");
}
