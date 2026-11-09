import assert from "node:assert/strict";
import { test } from "node:test";
import {
  AUDIT_SCHEMA_VERSION, auditJobSchema, createAuditJob, parseAuditJob, hvacSchema, waterHeaterSchema, distributionSchema,
  ceilingSchema, atticSchema, atticEntranceSchema, wallSchema, windowSchema, doorSchema, floorSchema,
  foundationSchema, loadGroupSchema, improvementSchema, ventilationSchema, cazSchema, safetySchema,
  utilitySchema, thermostatSchema, insulationSchema,
} from "../src/domain/audit/model.ts";
import { answered, field, length, valueOf } from "../src/domain/audit/fields.ts";
import { boolean, number, AuditDataError } from "../src/domain/audit/schema.ts";
import { catalogs, catalogSchema, confirmedPresets, ductLeakageAssumptions } from "../src/domain/options/catalogs.ts";
import { readFileSync } from "node:fs";

test("new audits have stable unique IDs, schema/revision and no invented observed values or external IDs", () => {
  const job = createAuditJob();
  assert.equal(job.schemaVersion, AUDIT_SCHEMA_VERSION);
  assert.equal(job.revision, 0);
  assert.equal(job.status, "draft");
  assert.equal(job.createdAt, job.updatedAt);
  assert.deepEqual(job.building.yearBuilt, { state: "unanswered" });
  assert.deepEqual(job.building.solar.present, { state: "unanswered" });
  assert.equal(job.integrations.servicetitan.jobId, null);
  assert.equal(job.integrations.snuggpro.jobId, null);
  assert.deepEqual(job.hvacSystems, []);
  assert.deepEqual(job.waterHeaters, []);
  assert.equal(job.layoutReference.snapshotId, null);
  assert.notEqual(job.id, createAuditJob().id);
  assert.equal(parseAuditJob(job).id, job.id);
});

test("all six observation meanings survive validation and JSON round trips", () => {
  const states = [
    { state: "unanswered" }, { state: "unknown", reason: "Owner does not know" },
    { state: "not_observed", reason: "Could not access" }, { state: "not_applicable", reason: "Absent" },
    answered(0), answered(false),
  ];
  for (const state of states) {
    const schema = field(state.state === "answered" && typeof state.value === "boolean" ? boolean : number);
    assert.deepEqual(schema.parse(JSON.parse(JSON.stringify(state))), state);
  }
  assert.equal(valueOf(answered(0)), 0);
  assert.equal(valueOf(answered(false)), false);
  assert.equal(valueOf({ state: "unknown", reason: "" }), undefined);
  assert.throws(() => field(number).parse({ state: "answered", value: null, provenance: null }), AuditDataError);
  assert.throws(() => field(number).parse({ state: "unknown", reason: "", value: 0 }), AuditDataError);
});

test("repeated entities are unlimited, separately identified and preserve existing/proposed data", () => {
  const job = createAuditJob();
  job.hvacSystems = Array.from({ length: 12 }, () => hvacSchema.create());
  job.waterHeaters = Array.from({ length: 5 }, () => waterHeaterSchema.create());
  job.improvements = [improvementSchema.create()];
  job.improvements[0].waterHeaterReplacement = answered("heat_pump");
  job.improvements[0].targetEntityId = answered(job.waterHeaters[0].id);
  const loaded = parseAuditJob(JSON.parse(JSON.stringify(job)));
  assert.equal(new Set(loaded.hvacSystems.map(({ id }) => id)).size, 12);
  assert.equal(loaded.waterHeaters[0].type.state, "unanswered");
  assert.equal(loaded.improvements[0].waterHeaterReplacement.value, "heat_pump");
});

test("every entity factory creates a valid independent structure", () => {
  for (const schema of [
    hvacSchema, waterHeaterSchema, distributionSchema, ceilingSchema, atticSchema, atticEntranceSchema,
    wallSchema, windowSchema, doorSchema, floorSchema, foundationSchema, loadGroupSchema, improvementSchema,
    ventilationSchema, cazSchema, safetySchema, utilitySchema, thermostatSchema, insulationSchema,
  ]) {
    const entity = schema.create();
    assert.deepEqual(schema.parse(entity), entity);
    assert.notEqual(entity.id, schema.create().id);
  }
  assert.deepEqual(auditJobSchema.parse(createAuditJob()).household.occupants, { state: "unanswered" });
});

test("measurements preserve units, estimate/range distinctions and provenance without conversion", () => {
  const job = createAuditJob();
  job.building.houseLength = answered({ kind: "range", lower: 20, upper: 25, unit: "ft" }, {
    source: "manual", recordedAt: new Date().toISOString(), reference: "Field note",
  });
  const loaded = parseAuditJob(job);
  assert.deepEqual(loaded.building.houseLength, job.building.houseLength);
  assert.throws(() => length.parse({ kind: "range", lower: 25, upper: 20, unit: "ft" }), AuditDataError);
  assert.throws(() => length.parse({ kind: "exact", value: 20, unit: "meters" }), AuditDataError);
  const heater = waterHeaterSchema.create();
  heater.uef = answered({ kind: "exact", value: 3.5, unit: "ratio" });
  assert.equal(waterHeaterSchema.parse(heater).uef.value.value, 3.5);
});

test("runtime decoding rejects malformed, missing, extra, nonfinite and future data without mutating input", () => {
  const cases = [
    (job) => { job.schemaVersion = AUDIT_SCHEMA_VERSION + 1; },
    (job) => { job.household.occupants = answered(NaN); },
    (job) => { job.building.yearBuilt = answered(Infinity); },
    (job) => { delete job.property; },
    (job) => { job.unsupported = true; },
    (job) => { job.hvacSystems = "invalid"; },
    (job) => { job.property.city = { state: "answered", value: "Town" }; },
    (job) => { job.auditMetadata.auditDate = answered("2026-02-30"); },
    (job) => { job.revision = -1; },
    (job) => { job.updatedAt = "2000-01-01T00:00:00.000Z"; },
    (job) => { job.id = ""; },
  ];
  for (const mutate of cases) {
    const job = createAuditJob();
    mutate(job);
    const before = structuredClone(job);
    assert.throws(() => parseAuditJob(job), AuditDataError);
    assert.deepEqual(job, before);
  }
});

test("duplicate internal IDs are rejected across entity families", () => {
  const job = createAuditJob();
  const hvac = hvacSchema.create();
  const heater = waterHeaterSchema.create();
  heater.id = hvac.id;
  job.hvacSystems.push(hvac);
  job.waterHeaters.push(heater);
  assert.throws(() => parseAuditJob(job), /Duplicate entity identifier/);
});

test("household is canonical, not duplicated under building", () => {
  const job = createAuditJob();
  job.household.occupants = answered(0);
  assert.equal(Object.hasOwn(job.building, "occupants"), false);
  assert.equal(parseAuditJob(job).household.occupants.value, 0);
});

test("catalogs have unique stable codes, provenance, and no unknown sentinel competing with field state", () => {
  for (const [name, entries] of Object.entries(catalogs)) {
    assert.equal(new Set(entries.map(({ code }) => code)).size, entries.length, name);
    assert.ok(entries.every(({ label, source }) => label && source));
    assert.ok(!entries.some(({ code }) => code === "unknown" || code === "not_observed"));
    assert.throws(() => catalogSchema(entries).parse("invented_api_value"), AuditDataError);
    assert.ok(Object.isFrozen(entries));
  }
  assert.deepEqual(catalogs.insulationTypes.filter((x) => x.legacyAlias).map((x) => x.legacyAlias), ["N", "FG", "BFG", "RF", "CE", "SPF", "R"]);
  assert.deepEqual(confirmedPresets.floorsAboveGrade, [1, 1.5, 2, 2.5, 3]);
  assert.deepEqual(ductLeakageAssumptions.map((x) => x.percent), [30, 15, 6, 3]);
  assert.equal(Object.hasOwn(confirmedPresets, "tankGallons"), false);
  assert.equal(Object.hasOwn(confirmedPresets, "coolingTons"), false);
});

test("new audit modules do not import the map or activate storage on import", () => {
  for (const name of ["model", "fields", "schema"]) {
    const text = readFileSync(new URL(`../src/domain/audit/${name}.ts`, import.meta.url), "utf8");
    assert.doesNotMatch(text, /(?:localStorage|EditorContext|editorReducer|App\.tsx|utils\/persistence)/);
  }
});
