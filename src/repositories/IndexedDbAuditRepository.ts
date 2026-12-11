import { parseAuditJob, type AuditJob } from "../domain/audit/model.ts";
import { evaluateCompletion, resolveCompletionProfile, type CompletionProfile } from "../domain/validation/completion.ts";
import { DEFAULT_PROFILE_ID } from "../domain/validation/defaultProfile.ts";
import { validateAudit } from "../domain/validation/validateAudit.ts";
import { valueOf } from "../domain/audit/fields.ts";
import { syncLayoutOpenings } from "../domain/envelope/layoutOpenings.ts";
import { AuditDataError, identifier, revision } from "../domain/audit/schema.ts";
import { AuditRepositoryError, type AuditRepository } from "./AuditRepository.ts";
import {
  AUDIT_DATABASE_NAME, AUDIT_DATABASE_VERSION, AUDIT_JOB_STORE, AUDIT_LAYOUT_STORE, AUDIT_MEASUREMENT_STORE, decodeAuditRecord, upgradeAuditDatabase,
  AUDIT_PHOTO_ASSET_STORE, AUDIT_PHOTO_ASSIGNMENT_STORE,
} from "./auditMigrations.ts";
import { PROPERTY_PHOTO_SUBSECTION, validatePhotoFiles, type AuditPhotoRepository, type LocalPhoto, type PhotoAssignment, type PhotoScope, type PropertyPhotoRepository } from "./AuditPhotos.ts";
import type { AuditReportSource } from "./AuditReportSource.ts";
import { parseLayoutDocument, parseLayoutProject, type LayoutDocument, type LayoutRepository, type LayoutVersion } from "../layout/layoutDocument.ts";
import type { Project } from "../types";
import { inferFloorPresetFromName, isAtticPreset } from "../constants/floors.ts";
import {
  decodeMeasurementSettings, getAtticClassification, getKneeWallSubtype, measurementSettingsSchema,
  type EnvelopeLinkKind, type MeasurementContext, type MeasurementRepository, type MeasurementSettings,
  type MeasurementSettingsInput,
} from "../measurements/model.ts";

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
function validateEnvelopeLinks(job: AuditJob, layout: LayoutDocument | null, settings: MeasurementSettings,
  previous: MeasurementSettings | null): void {
  const links = settings.envelopeLinks
  if (new Set(links.map(link => `${link.kind}:${link.recordId}`)).size !== links.length)
    throw new AuditRepositoryError("invalid_data", "Each envelope record may have one mapped-object selection.");
  for (const link of links) {
    const records: Record<EnvelopeLinkKind, readonly { id: string }[]> = {
      wall: job.envelope.walls, window: job.envelope.windows, skylight: job.envelope.skylights, door: job.envelope.doors,
    };
    if (!records[link.kind].some(item => item.id === link.recordId) || !layout ||
        link.layoutId !== layout.id || link.layoutRevision > layout.revision)
      throw new AuditRepositoryError("invalid_data", "Envelope map association does not belong to this audit.");
    const unchanged = previous?.envelopeLinks.some(item => JSON.stringify(item) === JSON.stringify(link));
    if (unchanged) continue;
    if (link.layoutRevision !== layout.revision || !link.objects.length ||
        new Set(link.objects.map(ref => `${ref.floorId}:${ref.objectId}`)).size !== link.objects.length ||
        link.objects.some(ref => !layout.project.floors.some(floor => floor.id === ref.floorId &&
          (link.kind === "wall" ? floor.wallSegments.some(segment => segment.id === ref.objectId) :
            floor.entities.some(entity => entity.id === ref.objectId && entity.type === link.kind)))))
      throw new AuditRepositoryError("invalid_data", "New envelope links must reference current mapped objects of the selected type.");
  }
}

const photoStores = [AUDIT_PHOTO_ASSET_STORE, AUDIT_PHOTO_ASSIGNMENT_STORE];
const recordedCompletion = (job: AuditJob) => job.status === "complete" && (job.review.localCompletion !== null || job.review.profileId !== null);
function invalidateCompletion(job: AuditJob): void {
  if (job.status === "complete") job.status = "in_progress";
  job.review.localCompletion = null;
}

export class IndexedDbAuditRepository implements AuditRepository, LayoutRepository, MeasurementRepository, AuditPhotoRepository, PropertyPhotoRepository {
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
    action: (store: IDBObjectStore, result: (value: T) => void, fail: (error: unknown) => void, tx: IDBTransaction) => void,
    additionalStores: string[] = [],
  ): Promise<T> {
    const database = await this.open();
    if (this.closed) throw new AuditRepositoryError("closed", "This audit repository is closed.");
    return new Promise<T>((resolve, reject) => {
      let tx: IDBTransaction;
      try {
        tx = database.transaction([AUDIT_JOB_STORE, ...additionalStores], mode);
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
        action(tx.objectStore(AUDIT_JOB_STORE), (value) => { outcome = { value }; }, fail, tx);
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
    if (snapshot.layoutReference.state !== "unassociated" || snapshot.layoutReference.snapshotId !== null) {
      throw new AuditRepositoryError("invalid_data", "Layout associations must be created transactionally.");
    }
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
          if (JSON.stringify(current.layoutReference) !== JSON.stringify(snapshot.layoutReference)) {
            throw new AuditRepositoryError("conflict", "Layout association changed; reload the audit before saving.");
          }
          if (current.revision !== snapshot.revision || current.createdAt !== snapshot.createdAt) {
            throw new AuditRepositoryError("conflict", "Audit changed elsewhere. Reload and resolve changes before saving.");
          }
          if (recordedCompletion(current)) invalidateCompletion(snapshot);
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

  async setLocalCompletion(id: string, expectedRevision: number, action: "complete" | "reopen", profile: CompletionProfile | null, acknowledgeManual = false): Promise<AuditJob> {
    return this.transaction("readwrite", (store, done, fail) => {
      const request = store.get(id);
      request.onsuccess = () => {
        try {
          if (!request.result) throw new AuditRepositoryError("not_found", "Audit no longer exists.");
          const job = decodeAuditRecord(request.result);
          if (job.revision !== expectedRevision) throw new AuditRepositoryError("conflict", "Audit changed elsewhere. Reload Review and try again.");
          if (action === "reopen" && job.status !== "complete" || job.status === "submitted") {
            throw new AuditRepositoryError("invalid_data", "This audit cannot change local completion status.");
          }
          if (action === "complete") {
            const usesDefault = profile?.id === DEFAULT_PROFILE_ID && job.review.profileId === null;
            if (profile ? !(usesDefault || resolveCompletionProfile(job, [profile])) || !evaluateCompletion(job, profile).canComplete :
              !acknowledgeManual || job.review.profileId !== null || validateAudit(job).some(issue => issue.severity === "error")) {
              throw new AuditRepositoryError("invalid_data", "Resolve blocking audit errors and satisfy the assigned policy, or explicitly acknowledge completion without a policy.");
            }
          }
          job.status = action === "complete" ? "complete" : "in_progress";
          job.revision = revision.parse(job.revision + 1);
          job.updatedAt = new Date(Math.max(Date.now(), Date.parse(job.updatedAt) + 1)).toISOString();
          if (action === "complete" && profile?.id === DEFAULT_PROFILE_ID && job.review.profileId === null) {
            job.review.profileId = profile.id;
            job.review.profileVersion = profile.version;
          }
          job.review.localCompletion = action === "complete" ? { at: job.updatedAt, basis: profile ? "policy" : "manual" } : null;
          store.put(job);
          done(job);
        } catch (error) { fail(error); }
      };
    });
  }

  private readPhotos(tx: IDBTransaction, jobId: string, done: (items: LocalPhoto[]) => void, fail: (error: Error) => void,
    section?: PhotoScope["section"]): void {
      const store = tx.objectStore(AUDIT_PHOTO_ASSIGNMENT_STORE);
      const request = section ? store.index("section").getAll([jobId, section]) : store.index("jobId").getAll(jobId);
      const assets = tx.objectStore(AUDIT_PHOTO_ASSET_STORE);
      request.onsuccess = () => {
        const assignments: PhotoAssignment[] = request.result;
        const photos: LocalPhoto[] = [];
        if (!assignments.length) done(photos);
        for (const assignment of assignments) {
          const get = assets.get(assignment.assetId);
          get.onsuccess = () => {
            const entry: Pick<LocalPhoto, "asset" | "image"> | undefined = get.result;
            if (!entry || entry.asset.jobId !== jobId) return fail(new Error("An assigned photo is unavailable."));
            photos.push({ ...entry, assignment });
            if (photos.length === assignments.length) done(photos.sort((a, b) => b.asset.addedAt.localeCompare(a.asset.addedAt)));
          };
        }
      };
  }

  async listPhotos({ jobId, section }: PhotoScope): Promise<LocalPhoto[]> {
    return this.transaction("readonly", (_jobs, done, fail, tx) => this.readPhotos(tx, jobId,
      items => done(items.filter(item => item.assignment.subsectionId !== PROPERTY_PHOTO_SUBSECTION)), fail, section), photoStores);
  }

  async getPropertyPhotos(jobIds: readonly string[]): Promise<Map<string, LocalPhoto>> {
    return this.transaction("readonly", (_jobs, done, fail, tx) => {
      const photos = new Map<string, LocalPhoto>();
      if (!jobIds.length) return done(photos);
      let pending = jobIds.length;
      const settle = () => { if (--pending === 0) done(photos); };
      for (const jobId of jobIds) {
        const request = tx.objectStore(AUDIT_PHOTO_ASSIGNMENT_STORE).index("section").getAll([jobId, "job"]);
        request.onerror = () => fail(request.error);
        request.onsuccess = () => {
          const assignment: PhotoAssignment | undefined = request.result.find(
            (item: PhotoAssignment) => item.subsectionId === PROPERTY_PHOTO_SUBSECTION);
          if (!assignment) return settle();
          const get = tx.objectStore(AUDIT_PHOTO_ASSET_STORE).get(assignment.assetId);
          get.onerror = () => fail(get.error);
          get.onsuccess = () => {
            const entry: Pick<LocalPhoto, "asset" | "image"> | undefined = get.result;
            if (entry) photos.set(jobId, { ...entry, assignment });
            settle();
          };
        };
      }
    }, photoStores);
  }

  async setPropertyPhoto(jobId: string, file: File, method: "camera-picker" | "file-picker"): Promise<void> {
    validatePhotoFiles([file]);
    return this.transaction("readwrite", (jobs, done, fail, tx) => {
      const exists = jobs.getKey(jobId);
      exists.onsuccess = () => {
        if (exists.result === undefined) return fail(new AuditRepositoryError("not_found", "The audit no longer exists."));
        const assets = tx.objectStore(AUDIT_PHOTO_ASSET_STORE);
        const assignments = tx.objectStore(AUDIT_PHOTO_ASSIGNMENT_STORE);
        const existing = assignments.index("section").getAll([jobId, "job"]);
        existing.onsuccess = () => {
          for (const old of existing.result as PhotoAssignment[]) {
            if (old.subsectionId !== PROPERTY_PHOTO_SUBSECTION) continue;
            assignments.delete(old.id);
            assets.delete(old.assetId);
          }
          const assetId = crypto.randomUUID();
          assets.add({ asset: { id: assetId, jobId, filename: file.name, mimeType: file.type, addedAt: new Date().toISOString(),
            source: { provider: "local", captureMethod: method, storage: "local-only" } }, image: file.slice(0, file.size, file.type) });
          assignments.add({ jobId, section: "job", subsectionId: PROPERTY_PHOTO_SUBSECTION, id: crypto.randomUUID(), assetId });
          done(undefined);
        };
      };
    }, photoStores);
  }

  async importPhotos(scope: PhotoScope, files: readonly File[], method: "camera-picker" | "file-picker"): Promise<void> {
    validatePhotoFiles(files);
    if (!files.length) return;
    return this.transaction("readwrite", (jobs, done, fail, tx) => {
      const request = jobs.getKey(scope.jobId);
      request.onsuccess = () => {
        if (request.result === undefined) return fail(new AuditRepositoryError("not_found", "The audit no longer exists."));
        const assets = tx.objectStore(AUDIT_PHOTO_ASSET_STORE);
        const assignments = tx.objectStore(AUDIT_PHOTO_ASSIGNMENT_STORE);
        const addedAt = new Date().toISOString();
        for (const file of files) {
          const assetId = crypto.randomUUID();
          assets.add({ asset: { id: assetId, jobId: scope.jobId, filename: file.name, mimeType: file.type, addedAt,
            source: { provider: "local", captureMethod: method, storage: "local-only" } }, image: file.slice(0, file.size, file.type) });
          assignments.add({ ...scope, id: crypto.randomUUID(), assetId });
        }
        done(undefined);
      };
    }, photoStores);
  }

  async unassignPhoto({ jobId, section }: PhotoScope, assignmentId: string): Promise<void> {
    return this.transaction("readwrite", (_jobs, done, fail, tx) => {
      const assignments = tx.objectStore(AUDIT_PHOTO_ASSIGNMENT_STORE);
      const request = assignments.get(assignmentId);
      request.onsuccess = () => {
        const assignment: PhotoAssignment | undefined = request.result;
        if (!assignment || assignment.jobId !== jobId || assignment.section !== section) {
          return fail(new AuditRepositoryError("not_found", "The photo is no longer assigned to this section."));
        }
        assignments.delete(assignmentId);
        const remaining = assignments.index("assetId").count(assignment.assetId);
        remaining.onsuccess = () => {
          if (!remaining.result) tx.objectStore(AUDIT_PHOTO_ASSET_STORE).delete(assignment.assetId);
          done(undefined);
        };
      };
    }, photoStores);
  }

  async delete(id: string, expectedRevision: number): Promise<void> {
    try { identifier.parse(id); revision.parse(expectedRevision); } catch (error) { throw storageError(error); }
    return this.transaction("readwrite", (store, done, fail, tx) => {
      const request = store.get(id);
      request.onsuccess = () => {
        try {
          if (request.result === undefined) throw new AuditRepositoryError("not_found", "Audit no longer exists.");
          if (decodeAuditRecord(request.result).revision !== expectedRevision) {
            throw new AuditRepositoryError("conflict", "Audit changed elsewhere; deletion was not performed.");
          }
          store.delete(id);
          for (const name of photoStores) {
            const keys = tx.objectStore(name).index("jobId").openKeyCursor(id);
            keys.onsuccess = () => {
              const cursor = keys.result;
              if (cursor) { tx.objectStore(name).delete(cursor.primaryKey); cursor.continue(); }
            };
          }
          tx.objectStore(AUDIT_MEASUREMENT_STORE).delete(id);
          const layouts = tx.objectStore(AUDIT_LAYOUT_STORE);
          const linked = layouts.index("jobId").getKey(id);
          linked.onsuccess = () => {
            if (linked.result !== undefined) layouts.delete(linked.result);
            done(undefined);
          };
        } catch (error) {
          fail(error);
        }
      };
    }, [AUDIT_LAYOUT_STORE, AUDIT_MEASUREMENT_STORE, ...photoStores]);
  }

  async getLayout(jobId: string): Promise<LayoutDocument | null> {
    identifier.parse(jobId);
    return this.transaction("readonly", (jobs, done, fail, tx) => {
      const request = jobs.get(jobId);
      request.onsuccess = () => {
        try {
          if (!request.result) throw new AuditRepositoryError("not_found", "Audit no longer exists.");
          const job = decodeAuditRecord(request.result);
          const linked = tx.objectStore(AUDIT_LAYOUT_STORE).index("jobId").get(jobId);
          linked.onsuccess = () => {
            try {
              const layout = linked.result === undefined ? null : parseLayoutDocument(linked.result);
              this.checkAssociation(job, layout);
              done(layout);
            } catch (error) { fail(error); }
          };
        } catch (error) { fail(error); }
      };
    }, [AUDIT_LAYOUT_STORE]);
  }

  private checkAssociation(job: AuditJob, layout: LayoutDocument | null) {
    if (layout ? layout.jobId !== job.id || job.layoutReference.state !== "associated" ||
        job.layoutReference.snapshotId !== layout.id :
        job.layoutReference.state !== "unassociated" || job.layoutReference.snapshotId !== null) {
      throw new AuditRepositoryError("invalid_data", "Job/layout association is inconsistent. No drawing was replaced.");
    }
  }

  async saveLayout(jobId: string, expected: LayoutVersion | null, project: Project): Promise<LayoutDocument> {
    identifier.parse(jobId);
    const snapshot = parseLayoutProject(project);
    return this.transaction("readwrite", (jobs, done, fail, tx) => {
      const request = jobs.get(jobId);
      request.onsuccess = () => {
        try {
          if (!request.result) throw new AuditRepositoryError("not_found", "Audit was deleted. Export your layout to preserve it.");
          const job = decodeAuditRecord(request.result);
          const layouts = tx.objectStore(AUDIT_LAYOUT_STORE);
          const linked = layouts.index("jobId").get(jobId);
          linked.onsuccess = () => {
            try {
              const current = linked.result === undefined ? null : parseLayoutDocument(linked.result);
              this.checkAssociation(job, current);
              if (current ? !expected || expected.id !== current.id || expected.revision !== current.revision : expected !== null) {
                throw new AuditRepositoryError("conflict", "Layout changed in another tab. Export your edits before reloading the saved layout.");
              }
              const now = new Date(Math.max(Date.now(), current ? Date.parse(current.updatedAt) + 1 : 0)).toISOString();
              const layout: LayoutDocument = {
                schemaVersion: 1, id: current?.id ?? identifier.create(), jobId,
                revision: (current?.revision ?? 0) + 1, createdAt: current?.createdAt ?? now, updatedAt: now, project: snapshot,
              };
              layouts.put(layout);
              // Window and door types follow the openings in the layout, so a layout save keeps them current.
              const openingsChanged = syncLayoutOpenings(job, snapshot, now);
              if (openingsChanged) parseAuditJob(job);
              if (!current || openingsChanged || recordedCompletion(job)) {
                if (!current) job.layoutReference = { state: "associated", snapshotId: layout.id, originalProjectId: snapshot.projectId };
                if (recordedCompletion(job)) invalidateCompletion(job);
                job.revision += 1;
                job.updatedAt = new Date(Math.max(Date.now(), Date.parse(job.updatedAt) + 1)).toISOString();
                jobs.put(job);
              }
              done(layout);
            } catch (error) { fail(error); }
          };
        } catch (error) { fail(error); }
      };
    }, [AUDIT_LAYOUT_STORE]);
  }

  async getMeasurementContext(jobId: string): Promise<MeasurementContext> {
    return this.readMeasurementContext(jobId, false);
  }

  async getReportSource(jobId: string): Promise<AuditReportSource> {
    return this.readMeasurementContext(jobId, true);
  }

  private async readMeasurementContext(jobId: string, includePhotos: boolean): Promise<AuditReportSource> {
    try { identifier.parse(jobId); } catch (error) { throw storageError(error); }
    return this.transaction("readonly", (jobs, done, fail, tx) => {
      const request = jobs.get(jobId);
      request.onsuccess = () => {
        try {
          if (!request.result) throw new AuditRepositoryError("not_found", "Audit no longer exists.");
          const job = decodeAuditRecord(request.result);
          const linked = tx.objectStore(AUDIT_LAYOUT_STORE).index("jobId").get(jobId);
          linked.onsuccess = () => {
            try {
              const layout = linked.result === undefined ? null : parseLayoutDocument(linked.result);
              this.checkAssociation(job, layout);
              // Catches up records saved before their layout's openings were reflected as types; saved with the next edit.
              if (layout) syncLayoutOpenings(job, layout.project, layout.updatedAt);
              const stored = tx.objectStore(AUDIT_MEASUREMENT_STORE).get(jobId);
              stored.onsuccess = () => {
                try {
                  const settings = stored.result === undefined ? null : decodeMeasurementSettings(stored.result);
                  if (settings && settings.jobId !== jobId) throw new AuditRepositoryError("invalid_data", "Measurement ownership is inconsistent.");
                  if (includePhotos) this.readPhotos(tx, jobId, photos => done({ job, layout, settings, photos }), fail);
                  else done({ job, layout, settings, photos: [] });
                } catch (error) { fail(error); }
              };
            } catch (error) { fail(error); }
          };
        } catch (error) { fail(error); }
      };
    }, [AUDIT_LAYOUT_STORE, AUDIT_MEASUREMENT_STORE, ...(includePhotos ? photoStores : [])]);
  }

  async saveMeasurementSettings(jobId: string, expectedRevision: number | null, settings: MeasurementSettingsInput): Promise<MeasurementSettings> {
    let snapshot: MeasurementSettings;
    try {
      if (expectedRevision !== null) revision.parse(expectedRevision);
      snapshot = measurementSettingsSchema.parse({ ...settings, schemaVersion: 3, jobId,
        revision: expectedRevision ?? 0, updatedAt: new Date().toISOString() });
      if (new Set(snapshot.assemblyLinks.map(link => link.ceilingId)).size !== snapshot.assemblyLinks.length) {
        throw new AuditRepositoryError("invalid_data", "Each ceiling assembly must have one geometry link containing its source objects.");
      }
    } catch (error) { throw storageError(error); }
    return this.transaction("readwrite", (jobs, done, fail, tx) => {
      const request = jobs.get(jobId);
      request.onsuccess = () => {
        try {
          if (!request.result) throw new AuditRepositoryError("not_found", "Audit no longer exists.");
          const job = decodeAuditRecord(request.result);
          const linked = tx.objectStore(AUDIT_LAYOUT_STORE).index("jobId").get(jobId);
          linked.onsuccess = () => {
            try {
              const layout = linked.result === undefined ? null : parseLayoutDocument(linked.result);
              this.checkAssociation(job, layout);
              const store = tx.objectStore(AUDIT_MEASUREMENT_STORE);
              const stored = store.get(jobId);
              stored.onsuccess = () => {
                try {
                  const current = stored.result === undefined ? null : decodeMeasurementSettings(stored.result);
                  if (current ? current.revision !== expectedRevision : expectedRevision !== null) {
                    throw new AuditRepositoryError("conflict", "Measurement overrides changed elsewhere. Reload before saving.");
                  }
                  validateEnvelopeLinks(job, layout, snapshot, current);
                  for (const link of snapshot.assemblyLinks) {
                    if (!layout || link.layoutId !== layout.id || link.layoutRevision > layout.revision) {
                      throw new AuditRepositoryError("invalid_data", "Assembly source must be a saved layout revision belonging to this job.");
                    }
                    const previous = current?.assemblyLinks.find(item => item.ceilingId === link.ceilingId);
                    // Retain stale links for review without blocking unrelated override edits.
                    if (previous && JSON.stringify(previous) === JSON.stringify(link)) continue;
                    if (link.layoutRevision !== layout.revision) {
                      throw new AuditRepositoryError("conflict", "New assembly links must reference the current saved layout revision.");
                    }
                    if (!job.envelope.ceilings.some(ceiling => ceiling.id === link.ceilingId) || !link.objects.length ||
                        new Set(link.objects.map(ref => JSON.stringify(ref))).size !== link.objects.length ||
                        link.objects.some(ref => !layout.project.floors.some(floor => floor.id === ref.floorId &&
                          floor.entities.some(entity => entity.id === ref.objectId && entity.type === "rectangle" &&
                            (link.category === "KNEE WALL" ? getKneeWallSubtype(entity) !== null :
                              isAtticPreset(floor.floorPreset ?? inferFloorPresetFromName(floor.name)) &&
                              getAtticClassification(entity) === link.category))))) {
                      throw new AuditRepositoryError("invalid_data", "New assembly references must identify existing category objects and ceiling assemblies.");
                    }
                  }
                  snapshot.revision = revision.parse((current?.revision ?? 0) + 1);
                  snapshot.updatedAt = new Date(Math.max(Date.now(), current ? Date.parse(current.updatedAt) + 1 : 0)).toISOString();
                  store.put(snapshot);
                  if (recordedCompletion(job)) {
                    invalidateCompletion(job);
                    job.revision = revision.parse(job.revision + 1);
                    job.updatedAt = new Date(Math.max(Date.now(), Date.parse(job.updatedAt) + 1)).toISOString();
                    jobs.put(job);
                  }
                  done(snapshot);
                } catch (error) { fail(error); }
              };
            } catch (error) { fail(error); }
          };
        } catch (error) { fail(error); }
      };
    }, [AUDIT_LAYOUT_STORE, AUDIT_MEASUREMENT_STORE]);
  }

  async saveAtticSnapshot(job: AuditJob, expectedSettingsRevision: number | null, settings: MeasurementSettingsInput) {
    let snapshot: AuditJob;
    let preferences: MeasurementSettings;
    try {
      snapshot = parseAuditJob(job);
      if (expectedSettingsRevision !== null) revision.parse(expectedSettingsRevision);
      preferences = measurementSettingsSchema.parse({
        ...settings, schemaVersion: 3, jobId: job.id, revision: expectedSettingsRevision ?? 0,
        updatedAt: new Date().toISOString(),
      });
      if (new Set(preferences.assemblyLinks.map(link => link.ceilingId)).size !== preferences.assemblyLinks.length) {
        throw new AuditRepositoryError("invalid_data", "Each ceiling can have only one geometry link.");
      }
    } catch (error) { throw storageError(error); }
    return this.transaction("readwrite", (jobs, done, fail, tx) => {
      const request = jobs.get(snapshot.id);
      request.onsuccess = () => {
        try {
          if (!request.result) throw new AuditRepositoryError("not_found", "Audit no longer exists.");
          const current = decodeAuditRecord(request.result);
          if (current.revision !== snapshot.revision || current.createdAt !== snapshot.createdAt ||
              JSON.stringify(current.layoutReference) !== JSON.stringify(snapshot.layoutReference)) {
            throw new AuditRepositoryError("conflict", "Audit changed elsewhere. Review the latest version before saving.");
          }
          const layoutRequest = tx.objectStore(AUDIT_LAYOUT_STORE).index("jobId").get(snapshot.id);
          layoutRequest.onsuccess = () => {
            try {
              const layout = layoutRequest.result === undefined ? null : parseLayoutDocument(layoutRequest.result);
              this.checkAssociation(current, layout);
              const measurements = tx.objectStore(AUDIT_MEASUREMENT_STORE);
              const settingsRequest = measurements.get(snapshot.id);
              settingsRequest.onsuccess = () => {
                try {
                  const stored = settingsRequest.result === undefined ? null : decodeMeasurementSettings(settingsRequest.result);
                  if (stored ? stored.revision !== expectedSettingsRevision : expectedSettingsRevision !== null) {
                    throw new AuditRepositoryError("conflict", "Attic measurements changed elsewhere. Review before saving.");
                  }
                  validateEnvelopeLinks(snapshot, layout, preferences, stored);
                  for (const [next, previous] of [
                    ...snapshot.hvacSystems.map(item => [item, current.hvacSystems.find(old => old.id === item.id)] as const),
                    ...snapshot.waterHeaters.map(item => [item, current.waterHeaters.find(old => old.id === item.id)] as const),
                  ]) {
                    if (!next.marker || JSON.stringify(next.marker) === JSON.stringify(previous?.marker)) continue;
                    if (!layout || next.marker.layoutId !== layout.id ||
                        !layout.project.floors.some(floor => floor.id === next.marker!.floorId &&
                          floor.entities.some(entity => entity.id === next.marker!.objectId &&
                            entity.type === next.marker!.type))) {
                      throw new AuditRepositoryError("invalid_data", "Equipment marker must reference a current Home Layout object.");
                    }
                  }
                  for (const link of preferences.assemblyLinks) {
                    if (!layout || link.layoutId !== layout.id || link.layoutRevision > layout.revision ||
                        !snapshot.envelope.ceilings.some(ceiling => ceiling.id === link.ceilingId &&
                          valueOf(ceiling.type) === ({ FLAT: 'flat', SLOPE: 'sloped',
                            'KNEE WALL': 'knee_wall', VAULT: 'vaulted' } as const)[link.category])) {
                      throw new AuditRepositoryError("invalid_data", "Assembly link does not belong to this audit and attic category.");
                    }
                    const previous = stored?.assemblyLinks.find(item => item.ceilingId === link.ceilingId);
                    if (previous && JSON.stringify(previous) === JSON.stringify(link)) continue;
                    if (link.layoutRevision !== layout.revision || link.objects.length === 0 ||
                        new Set(link.objects.map(ref => JSON.stringify(ref))).size !== link.objects.length ||
                        link.objects.some(ref => !layout.project.floors.some(floor => floor.id === ref.floorId &&
                          floor.entities.some(entity => entity.id === ref.objectId && entity.type === "rectangle" &&
                            (link.category === "KNEE WALL" ? getKneeWallSubtype(entity) !== null :
                              isAtticPreset(floor.floorPreset ?? inferFloorPresetFromName(floor.name)) &&
                              getAtticClassification(entity) === link.category))))) {
                      throw new AuditRepositoryError("invalid_data", "New geometry links must reference current mapped attic objects.");
                    }
                  }
                  if (recordedCompletion(current)) invalidateCompletion(snapshot);
                  snapshot.revision = revision.parse(current.revision + 1);
                  snapshot.updatedAt = new Date(Math.max(Date.now(), Date.parse(current.updatedAt) + 1)).toISOString();
                  preferences.revision = revision.parse((stored?.revision ?? 0) + 1);
                  preferences.updatedAt = new Date(Math.max(Date.now(), stored ? Date.parse(stored.updatedAt) + 1 : 0)).toISOString();
                  jobs.put(snapshot);
                  measurements.put(preferences);
                  done({ job: snapshot, settings: preferences });
                } catch (error) { fail(error); }
              };
            } catch (error) { fail(error); }
          };
        } catch (error) { fail(error); }
      };
    }, [AUDIT_LAYOUT_STORE, AUDIT_MEASUREMENT_STORE]);
  }

  close(): void {
    this.closed = true;
    this.cancelOpen?.();
    this.database?.close();
    this.database = null;
  }
}
