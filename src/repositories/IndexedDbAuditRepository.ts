import { parseAuditJob, type AuditJob } from "../domain/audit/model.ts";
import { AuditDataError, identifier, revision } from "../domain/audit/schema.ts";
import { AuditRepositoryError, type AuditRepository } from "./AuditRepository.ts";
import {
  AUDIT_DATABASE_NAME, AUDIT_DATABASE_VERSION, AUDIT_JOB_STORE, decodeAuditRecord, upgradeAuditDatabase,
} from "./auditMigrations.ts";

function storageError(error: unknown): AuditRepositoryError {
  if (error instanceof AuditRepositoryError) return error;
  if (error instanceof AuditDataError) {
    return new AuditRepositoryError("invalid_data", error.message, error);
  }
  const name = error instanceof Error || error instanceof DOMException ? error.name : "";
  if (name === "QuotaExceededError") {
    return new AuditRepositoryError("quota_exceeded", "Audit storage is full. The save did not complete.", error);
  }
  if (name === "VersionError") {
    return new AuditRepositoryError("unsupported_schema", "Audit storage was created by a newer application.", error);
  }
  return new AuditRepositoryError("storage_failure", "Audit storage operation failed; do not report it as saved.", error);
}

interface RepositoryOptions {
  indexedDB?: IDBFactory;
  databaseName?: string;
}

export class IndexedDbAuditRepository implements AuditRepository {
  private readonly factory: IDBFactory | undefined;
  private readonly databaseName: string;
  private database: IDBDatabase | null = null;
  private opening: Promise<IDBDatabase> | null = null;
  private cancelOpen: (() => void) | null = null;
  private closed = false;

  constructor(options: RepositoryOptions = {}) {
    this.factory = options.indexedDB ?? globalThis.indexedDB;
    this.databaseName = options.databaseName ?? AUDIT_DATABASE_NAME;
    if (this.databaseName !== AUDIT_DATABASE_NAME &&
        !this.databaseName.startsWith(`${AUDIT_DATABASE_NAME}-test-`)) {
      throw new AuditRepositoryError("invalid_data", "Custom database names must use the isolated audit test prefix.");
    }
  }

  private async open(): Promise<IDBDatabase> {
    if (this.closed) throw new AuditRepositoryError("closed", "This audit repository is closed.");
    if (this.database) return this.database;
    if (!this.factory) throw new AuditRepositoryError("unavailable", "IndexedDB is not available. Audit data cannot be saved.");
    if (!this.opening) {
      const factory = this.factory;
      this.opening = new Promise<IDBDatabase>((resolve, reject) => {
        let finished = false;
        let upgradeError: unknown;
        const fail = (error: unknown) => {
          if (finished) return;
          finished = true;
          reject(storageError(error));
        };
        this.cancelOpen = () => fail(new AuditRepositoryError("closed", "Repository closed before storage opened."));
        let request: IDBOpenDBRequest;
        try {
          request = factory.open(this.databaseName, AUDIT_DATABASE_VERSION);
        } catch (error) {
          fail(error);
          return;
        }
        request.onblocked = () => fail(new AuditRepositoryError("blocked",
          "Another tab is blocking the audit database upgrade. Close that tab and retry."));
        request.onupgradeneeded = (event) => {
          if (finished) {
            request.transaction?.abort();
            return;
          }
          try {
            upgradeAuditDatabase(request.result, event.oldVersion);
          } catch (error) {
            upgradeError = error;
            request.transaction?.abort();
          }
        };
        request.onerror = () => fail(upgradeError ?? request.error);
        request.onsuccess = () => {
          const database = request.result;
          if (finished) {
            database.close();
            return;
          }
          finished = true;
          database.onversionchange = () => {
            database.close();
            if (this.database === database) this.database = null;
          };
          database.onclose = () => {
            if (this.database === database) this.database = null;
          };
          this.database = database;
          resolve(database);
        };
      });
    }
    try {
      return await this.opening;
    } finally {
      this.opening = null;
      this.cancelOpen = null;
    }
  }

  private async transaction<T>(
    mode: IDBTransactionMode,
    action: (store: IDBObjectStore, result: (value: T) => void, fail: (error: unknown) => void) => void,
  ): Promise<T> {
    const database = await this.open();
    if (this.closed) throw new AuditRepositoryError("closed", "This audit repository is closed.");
    return new Promise<T>((resolve, reject) => {
      let tx: IDBTransaction;
      try {
        tx = database.transaction(AUDIT_JOB_STORE, mode);
      } catch (error) {
        reject(storageError(error));
        return;
      }
      let outcome: { value: T } | undefined;
      let failure: unknown;
      const fail = (error: unknown) => {
        failure = error;
        try {
          tx.abort();
        } catch (abortError) {
          reject(storageError(failure ?? abortError));
        }
      };
      tx.onerror = () => { failure ??= tx.error; };
      tx.onabort = () => reject(storageError(failure ?? tx.error));
      // A successful request is not a successful save until the enclosing transaction commits.
      tx.oncomplete = () => outcome
        ? resolve(outcome.value)
        : reject(new AuditRepositoryError("storage_failure", "Audit transaction completed without a result."));
      try {
        action(tx.objectStore(AUDIT_JOB_STORE), (value) => { outcome = { value }; }, fail);
      } catch (error) {
        fail(error);
      }
    });
  }

  async create(job: AuditJob): Promise<AuditJob> {
    let snapshot: AuditJob;
    try {
      snapshot = parseAuditJob(job);
    } catch (error) {
      throw storageError(error);
    }
    if (snapshot.revision !== 0) throw new AuditRepositoryError("conflict", "A new audit must have revision zero.");
    return this.transaction("readwrite", (store, done, fail) => {
      const request = store.get(snapshot.id);
      request.onsuccess = () => {
        try {
          if (request.result !== undefined) throw new AuditRepositoryError("conflict", "An audit with this ID already exists.");
          snapshot.revision = 1;
          snapshot.updatedAt = new Date(Math.max(Date.now(), Date.parse(snapshot.createdAt))).toISOString();
          store.add(snapshot);
          done(snapshot);
        } catch (error) {
          fail(error);
        }
      };
    });
  }

  async get(id: string): Promise<AuditJob | null> {
    try { identifier.parse(id); } catch (error) { throw storageError(error); }
    return this.transaction("readonly", (store, done, fail) => {
      const request = store.get(id);
      request.onsuccess = () => {
        try { done(request.result === undefined ? null : decodeAuditRecord(request.result)); }
        catch (error) { fail(error); }
      };
    });
  }

  async list(): Promise<AuditJob[]> {
    return this.transaction("readonly", (store, done, fail) => {
      const jobs: AuditJob[] = [];
      const request = store.openCursor();
      request.onsuccess = () => {
        try {
          const cursor = request.result;
          if (!cursor) {
            done(jobs.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || a.id.localeCompare(b.id)));
            return;
          }
          jobs.push(decodeAuditRecord(cursor.value));
          cursor.continue();
        } catch (error) {
          fail(error);
        }
      };
    });
  }

  async save(job: AuditJob): Promise<AuditJob> {
    let snapshot: AuditJob;
    try { snapshot = parseAuditJob(job); } catch (error) { throw storageError(error); }
    return this.transaction("readwrite", (store, done, fail) => {
      const request = store.get(snapshot.id);
      request.onsuccess = () => {
        try {
          if (request.result === undefined) throw new AuditRepositoryError("not_found", "Audit no longer exists.");
          const current = decodeAuditRecord(request.result);
          if (current.revision !== snapshot.revision || current.createdAt !== snapshot.createdAt) {
            throw new AuditRepositoryError("conflict", "Audit changed elsewhere. Reload and resolve changes before saving.");
          }
          snapshot.revision = revision.parse(current.revision + 1);
          snapshot.updatedAt = new Date(Math.max(Date.now(), Date.parse(current.updatedAt))).toISOString();
          store.put(snapshot);
          done(snapshot);
        } catch (error) {
          fail(error);
        }
      };
    });
  }

  async delete(id: string, expectedRevision: number): Promise<void> {
    try { identifier.parse(id); revision.parse(expectedRevision); } catch (error) { throw storageError(error); }
    return this.transaction("readwrite", (store, done, fail) => {
      const request = store.get(id);
      request.onsuccess = () => {
        try {
          if (request.result === undefined) throw new AuditRepositoryError("not_found", "Audit no longer exists.");
          if (decodeAuditRecord(request.result).revision !== expectedRevision) {
            throw new AuditRepositoryError("conflict", "Audit changed elsewhere; deletion was not performed.");
          }
          store.delete(id);
          done(undefined);
        } catch (error) {
          fail(error);
        }
      };
    });
  }

  close(): void {
    this.closed = true;
    this.cancelOpen?.();
    this.database?.close();
    this.database = null;
  }
}
