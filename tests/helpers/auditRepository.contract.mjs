import { createAuditJob } from "../../src/domain/audit/model.ts";
import { answered } from "../../src/domain/audit/fields.ts";
import { IndexedDbAuditRepository } from "../../src/repositories/IndexedDbAuditRepository.ts";
import { AUDIT_DATABASE_NAME, AUDIT_DATABASE_VERSION, AUDIT_JOB_STORE } from "../../src/repositories/auditMigrations.ts";

function equal(actual, expected) {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`Expected ${JSON.stringify(expected)}; received ${JSON.stringify(actual)}`);
  }
}
export async function rejectsCode(operation, code) {
  try { await operation(); } catch (error) {
    if (error.code === code) return;
    throw new Error(`Expected repository error ${code}; received ${String(error)}`, { cause: error });
  }
  throw new Error(`Expected rejection ${code}, but operation succeeded`);
}
export function openRaw(factory, name, version) {
  return new Promise((resolve, reject) => {
    const request = factory.open(name, version);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error("Test database upgrade blocked"));
  });
}
export function rawWrite(db, value) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(AUDIT_JOB_STORE, "readwrite");
    tx.objectStore(AUDIT_JOB_STORE).put(value);
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error);
  });
}

export const repositoryCases = [
  {
    name: "creates schema, commits a draft, closes and reopens with all field states",
    async run({ repo, newRepo }) {
      equal(await repo.list(), []);
      const draft = createAuditJob();
      draft.household.occupants = answered(0);
      draft.household.hoa = answered(false);
      draft.household.bedrooms = { state: "unknown", reason: "Not known" };
      draft.household.bathrooms = { state: "not_observed", reason: "Not accessed" };
      draft.household.yearsOwned = { state: "not_applicable", reason: "Renter" };
      const saved = await repo.create(draft);
      equal(draft.revision, 0);
      equal(saved.revision, 1);
      repo.close();
      const reopened = newRepo();
      equal(await reopened.get(saved.id), saved);
      equal(await reopened.get("missing"), null);
    },
  },
  {
    name: "isolates jobs and snapshots mutable input before asynchronous saves",
    async run({ repo }) {
      const a = await repo.create(createAuditJob());
      const b = await repo.create(createAuditJob());
      a.property.city = answered("Alpha");
      const promise = repo.save(a);
      a.property.city = answered("Mutated after call");
      const saved = await promise;
      equal(saved.property.city.value, "Alpha");
      equal((await repo.get(b.id)).property.city.state, "unanswered");
      saved.property.city = answered("Mutated result");
      equal((await repo.get(a.id)).property.city.value, "Alpha");
      equal((await repo.list()).length, 2);
    },
  },
  {
    name: "concurrent writers use transactional revisions, with exactly one winner",
    async run({ repo, newRepo }) {
      const saved = await repo.create(createAuditJob());
      const other = newRepo();
      const one = await repo.get(saved.id);
      const two = await other.get(saved.id);
      one.property.city = answered("One");
      two.property.city = answered("Two");
      const results = await Promise.allSettled([repo.save(one), other.save(two)]);
      equal(results.filter((result) => result.status === "fulfilled").length, 1);
      equal(results.filter((result) => result.status === "rejected")[0].reason.code, "conflict");
      equal((await repo.get(saved.id)).revision, 2);
    },
  },
  {
    name: "duplicate creation and stale deletion cannot overwrite or delete another revision",
    async run({ repo }) {
      const draft = createAuditJob();
      const original = await repo.create(draft);
      await rejectsCode(() => repo.create(draft), "conflict");
      const next = await repo.save(original);
      await rejectsCode(() => repo.delete(next.id, original.revision), "conflict");
      equal((await repo.get(next.id)).revision, next.revision);
      await repo.delete(next.id, next.revision);
      equal(await repo.get(next.id), null);
      await rejectsCode(() => repo.save(next), "not_found");
      await rejectsCode(() => repo.delete(next.id, next.revision), "not_found");
    },
  },
  {
    name: "malformed writes fail before changing persisted data",
    async run({ repo }) {
      const saved = await repo.create(createAuditJob());
      const corrupt = structuredClone(saved);
      corrupt.household.occupants = answered(NaN);
      await rejectsCode(() => repo.save(corrupt), "invalid_data");
      equal(await repo.get(saved.id), saved);
      await rejectsCode(() => repo.get(""), "invalid_data");
      await rejectsCode(() => repo.delete(saved.id, -1), "invalid_data");
      const altered = structuredClone(saved);
      altered.createdAt = "2000-01-01T00:00:00.000Z";
      await rejectsCode(() => repo.save(altered), "conflict");
    },
  },
  {
    name: "future record versions fail closed without overwriting or hiding the original",
    async run({ repo, raw }) {
      const saved = await repo.create(createAuditJob());
      const future = { ...saved, schemaVersion: 999, futureData: { preserve: true } };
      const db = await raw();
      await rawWrite(db, future);
      await rejectsCode(() => repo.get(saved.id), "unsupported_schema");
      await rejectsCode(() => repo.list(), "unsupported_schema");
      await rejectsCode(() => repo.save(saved), "unsupported_schema");
      await rejectsCode(() => repo.delete(saved.id, saved.revision), "unsupported_schema");
      equal(await new Promise((resolve, reject) => {
        const request = db.transaction(AUDIT_JOB_STORE).objectStore(AUDIT_JOB_STORE).get(saved.id);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      }), future);
    },
  },
  {
    name: "corrupt records missing indexed fields are surfaced, not silently skipped",
    async run({ repo, raw }) {
      await repo.list();
      const db = await raw();
      await rawWrite(db, { id: "corrupt", schemaVersion: 1 });
      await rejectsCode(() => repo.list(), "invalid_data");
      await rejectsCode(() => repo.get("corrupt"), "invalid_data");
    },
  },
  {
    name: "future database versions preserve data and force an explicit unsupported-version error",
    async run({ repo, factory, name, raw }) {
      const saved = await repo.create(createAuditJob());
      await raw(AUDIT_DATABASE_VERSION + 1);
      await rejectsCode(() => repo.get(saved.id), "unsupported_schema");
      const db = await openRaw(factory, name, AUDIT_DATABASE_VERSION + 1);
      db.close();
    },
  },
  {
    name: "closed repositories reject operations instead of reopening silently",
    async run({ repo }) {
      await repo.list();
      repo.close();
      await rejectsCode(() => repo.list(), "closed");
    },
  },
];

export async function runRepositoryCase(factory, testCase) {
  const name = `${AUDIT_DATABASE_NAME}-test-${crypto.randomUUID()}`;
  const repositories = [];
  const rawConnections = [];
  const newRepo = () => {
    const repository = new IndexedDbAuditRepository({ indexedDB: factory, databaseName: name });
    repositories.push(repository);
    return repository;
  };
  try {
    await testCase.run({
      name, factory, newRepo, repo: newRepo(),
      raw: async (version = AUDIT_DATABASE_VERSION) => {
        const db = await openRaw(factory, name, version);
        rawConnections.push(db);
        return db;
      },
    });
  } finally {
    repositories.forEach((repo) => repo.close());
    rawConnections.forEach((db) => db.close());
    await new Promise((resolve, reject) => {
      const request = factory.deleteDatabase(name);
      request.onsuccess = () => resolve();
      request.onerror = () => reject(request.error);
      request.onblocked = () => reject(new Error(`Test cleanup blocked for ${name}`));
    });
  }
}

export async function runNativeRepositoryTests() {
  if (!globalThis.indexedDB) throw new Error("Native IndexedDB is required");
  const results = [];
  for (const testCase of repositoryCases) {
    await runRepositoryCase(globalThis.indexedDB, testCase);
    results.push({ name: testCase.name, passed: true });
  }
  return results;
}
