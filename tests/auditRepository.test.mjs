import assert from "node:assert/strict";
import { test } from "node:test";
import { IDBFactory, IDBObjectStore } from "fake-indexeddb";
import { createAuditJob } from "../src/domain/audit/model.ts";
import { IndexedDbAuditRepository } from "../src/repositories/IndexedDbAuditRepository.ts";
import { upgradeAuditDatabase, AUDIT_DATABASE_NAME } from "../src/repositories/auditMigrations.ts";
import { repositoryCases, runRepositoryCase, rejectsCode } from "./helpers/auditRepository.contract.mjs";

for (const testCase of repositoryCases) {
  test(testCase.name, () => runRepositoryCase(new IDBFactory(), testCase));
}

test("quota failures reject and keep the previous record", async (t) => {
  await runRepositoryCase(new IDBFactory(), {
    async run({ repo }) {
      const saved = await repo.create(createAuditJob());
      const mock = t.mock.method(IDBObjectStore.prototype, "put", () => {
        throw new DOMException("Storage full", "QuotaExceededError");
      });
      await rejectsCode(() => repo.save(saved), "quota_exceeded");
      mock.mock.restore();
      assert.deepEqual(await repo.get(saved.id), saved);
    },
  });
});

test("a write request succeeding does not resolve a transaction that subsequently aborts", async (t) => {
  await runRepositoryCase(new IDBFactory(), {
    async run({ repo }) {
      const saved = await repo.create(createAuditJob());
      const put = IDBObjectStore.prototype.put;
      const mock = t.mock.method(IDBObjectStore.prototype, "put", function (...args) {
        const request = put.apply(this, args);
        request.addEventListener("success", () => this.transaction.abort());
        return request;
      });
      await rejectsCode(() => repo.save(saved), "storage_failure");
      mock.mock.restore();
      assert.deepEqual(await repo.get(saved.id), saved);
    },
  });
});

test("absent IndexedDB rejects explicitly; no in-memory success fallback exists", async (t) => {
  if (Object.hasOwn(globalThis, "indexedDB")) t.mock.property(globalThis, "indexedDB", undefined);
  const repo = new IndexedDbAuditRepository();
  await rejectsCode(() => repo.create(createAuditJob()), "unavailable");
  repo.close();
});

test("database-open errors and blocked opens reject explicitly", async () => {
  const throwing = new IndexedDbAuditRepository({ indexedDB: { open() { throw new Error("Permission denied"); } } });
  await rejectsCode(() => throwing.list(), "storage_failure");
  throwing.close();
  const request = {};
  const blocked = new IndexedDbAuditRepository({
    indexedDB: { open() { queueMicrotask(() => request.onblocked()); return request; } },
  });
  await rejectsCode(() => blocked.list(), "blocked");
  let closed = false;
  request.result = { close() { closed = true; } };
  request.onsuccess();
  assert.equal(closed, true);
  blocked.close();
});

test("unsupported migrations and non-isolated database names fail without creating stores", () => {
  let created = false;
  assert.throws(() => upgradeAuditDatabase({ createObjectStore() { created = true; } }, 999), { code: "unsupported_schema" });
  assert.equal(created, false);
  assert.throws(() => new IndexedDbAuditRepository({ databaseName: "map-data" }), { code: "invalid_data" });
  assert.doesNotThrow(() => new IndexedDbAuditRepository({
    indexedDB: new IDBFactory(), databaseName: `${AUDIT_DATABASE_NAME}-test-valid`,
  }));
});
