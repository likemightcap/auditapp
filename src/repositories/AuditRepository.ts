import type { AuditJob } from "../domain/audit/model.ts";
import type { CompletionProfile } from "../domain/validation/completion.ts";
import type { AuditReportSource } from "./AuditReportSource.ts";

export type RepositoryErrorCode =
  | "unavailable" | "blocked" | "closed" | "quota_exceeded" | "conflict" | "not_found"
  | "invalid_data" | "unsupported_schema" | "storage_failure";

export class AuditRepositoryError extends Error {
  readonly code: RepositoryErrorCode;

  constructor(code: RepositoryErrorCode, message: string, cause?: unknown) {
    super(message, { cause });
    this.name = "AuditRepositoryError";
    this.code = code;
  }
}

export interface AuditRepository {
  create(job: AuditJob): Promise<AuditJob>;
  get(id: string): Promise<AuditJob | null>;
  list(): Promise<AuditJob[]>;
  save(job: AuditJob): Promise<AuditJob>;
  getReportSource?(id: string): Promise<AuditReportSource>;
  setLocalCompletion?(id: string, expectedRevision: number, action: "complete" | "reopen", profile: CompletionProfile | null, acknowledgeManual?: boolean): Promise<AuditJob>;
  delete(id: string, expectedRevision: number): Promise<void>;
  close(): void;
}
