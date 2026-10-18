# Phase 1A: isolated audit foundation

Implemented October 18, 2026. No shell, screens, routing, map integration, service-worker changes, or external API connections are included.

The existing map's source, entry, styles, context/reducer, persistence helpers, JSON schema, assets, and tests remain unchanged. New audit modules are not imported by the map entry. The planned future shell still uses a separate document; it has not been implemented.

## New files

| File | Responsibility |
|---|---|
| [schema.ts](../src/domain/audit/schema.ts) | Small runtime schema primitives; inferred TypeScript types and independent factories |
| [fields.ts](../src/domain/audit/fields.ts) | Observation states, provenance, explicit units, exact/estimated/range measurements |
| [model.ts](../src/domain/audit/model.ts) | Canonical version-1 audit aggregate, repeatable entity schemas/factories, full-record decoding |
| [catalogs.ts](../src/domain/options/catalogs.ts) | Application-owned option codes, labels, source attribution, paper aliases and confirmed presets |
| [applicability.ts](../src/domain/validation/applicability.ts) | Applicable/inapplicable/undetermined observations with stable entity-based paths |
| [validateAudit.ts](../src/domain/validation/validateAudit.ts) | Numerical, conditional, relationship, and consistency checks |
| [completion.ts](../src/domain/validation/completion.ts) | Explicit versioned policy evaluation, per-module/overall completion, review issues |
| [AuditRepository.ts](../src/repositories/AuditRepository.ts) | Repository interface and typed error codes |
| [auditMigrations.ts](../src/repositories/auditMigrations.ts) | Separate database/record versions, initial schema creation and fail-closed decoding |
| [IndexedDbAuditRepository.ts](../src/repositories/IndexedDbAuditRepository.ts) | Native IndexedDB transactions, optimistic revisions and lifecycle handling |
| [auditModel.test.mjs](../tests/auditModel.test.mjs) | Factories, field states, catalogs, round trips, invalid records and ID uniqueness |
| [auditValidation.test.mjs](../tests/auditValidation.test.mjs) | Applicability, completion, numerical thresholds and equipment/testing rules |
| [auditRepository.test.mjs](../tests/auditRepository.test.mjs) | Repository contract and injected storage-failure tests |
| [auditRepository.contract.mjs](../tests/helpers/auditRepository.contract.mjs) | Shared fake/native IndexedDB contract tests with isolated database cleanup |
| [auditTypes.typecheck.ts](../tests/auditTypes.typecheck.ts) | Positive/negative compile-time contract checks |
| [tsconfig.audit.json](../tsconfig.audit.json) | Strict type checking for new modules only; map compiler settings unchanged |

This document and the README link are the only documentation changes. Package manifests add only the `fake-indexeddb` development dependency and the audit-only type-check command; existing resolved dependency versions are not upgraded.

## Domain boundaries

`AuditJob` owns job/customer/property data, a single shared household record, building observations, repeatable envelope assemblies, HVAC equipment, distribution systems, load groups, water heaters, proposed improvements, testing, utility periods, thermostats, unresolved raw observations, layout references, external IDs, and review metadata.

Each repeatable entity receives a full UUID when created. IDs remain unchanged through decoding and saving. Duplicate internal IDs are rejected across the entire aggregate.

Factories such as `createAuditJob()`, `hvacSchema.create()`, and `waterHeaterSchema.create()` create independent records with **unanswered observations**, not equipment defaults. A new job starts at schema version 1, revision 0, and internal Draft status. No customer fixtures are inserted into production storage.

Runtime schemas are the source of both structural validation and inferred TypeScript types, avoiding separate type/decoder definitions that could drift. This is not a generic form-rendering engine. Schemas reject unexpected/missing properties, bad field states, non-finite numbers, invalid dates, invalid units/catalog codes, and duplicate IDs. They do not replace domain validation: a structurally valid but incomplete or inconsistent draft can still be saved for later correction.

### Observation state

```ts
type Field<T> =
  | { state: "unanswered" }
  | { state: "answered"; value: T; provenance: Provenance | null }
  | { state: "unknown" | "not_observed" | "not_applicable"; reason: string };
```

Zero and false are answered values. Missing/null values are never substituted for those observations. `valueOf()` returns undefined only for a non-answered state.

Measurements preserve exact, estimated, or bounded-range observations and their original units. An insulation range is not converted to an exact thickness. EF/UEF are ratios, including legitimate values above 1, rather than guessed API integers. No derived ACH50, solar size, geometry, or unit conversions are calculated.

Observations and proposed improvements are separate. Ambiguous paper measurements can be retained with their original label, raw observation, unit description and decision reference, without inventing a dimensional meaning.

### Catalogs

Canonical codes are application-owned, not external payload enums. Unknown/not-observed states belong to Field, not duplicated dropdown sentinels. The insulation catalog retains N/FG/BFG/RF/CE/SPF/R aliases. Confirmed floor and wall-height presets are available; corrupted tonnage/tank-capacity presets are deliberately absent.

Duct leakage percentages and duct-location presets are explicitly paper-form assumptions. They never become measured observations or automatic factory defaults.

## Validation and completion

Call `collectObservations(job)` for stable field paths and applicability; call `validateAudit(job)` for domain issues.

- Solar/pool details, attached shared walls, envelope presence, crawlspace/foundation records, heating/cooling fields, relevant efficiencies/venting, tank capacity, duct tests, ventilation schedules, utilities, and advanced thermostat schedules have conditional applicability.
- Hidden observations are retained, excluded from required counts and active numerical checks, and made reviewable as inactive data.
- Requiredness is **not inferred from the paper inventory**. `evaluateCompletion(job, profile)` requires a caller-provided, named/versioned `CompletionProfile`; no funding-program requirement policy has been invented.
- The profile's `requirement(observation)` returns null, `observation`, `definitive`, or `exact`. The observation policy accepts unknown/not-observed; the other policies require a definite answer, and exact rejects estimated/range measurements.
- Zero applicable requirements produce 100% for that policy, not a divide-by-zero result. This does not mean the job is submission-ready.
- Undetermined applicability produces a null percentage and Needs Attention rather than claiming 100%.
- Overall percentages aggregate applicable required observations, not unweighted module percentages.
- Cross-field contradictions can produce Needs Attention even when every required field is answered.
- Review issues contain a stable rule ID, module, entity ID, field path, severity, and message. Reordering an entity does not change its path.

An eventual screen must use an approved profile, not an all-optional placeholder, before advertising field completion. External submission readiness is not implemented.

### Important numerical rules

- Foundation/custom duct shares: values in 0-100, total no greater than 100, known total of 100 when declared complete.
- Totals are compared at hundredth-percent precision. Tests cover 99, 100, 101, unknown values, negatives, zero and 33.33/33.33/33.34.
- Shared-wall percentages describe each side independently; they do not have a four-side sum requirement.
- HVAC heating/cooling totals are separate per served-load group. Equipment components do not each claim the parent's load share. Entered shares without a load group are flagged.
- Measured duct leakage needs exact flow, pressure, and total-versus-outside context. A pressure other than 25 Pa is not labeled CFM25.
- Measured CFM50 needs measured 50 Pa context. ACH50 needs supporting CFM50 and positive conditioned volume; the module does not calculate a result.
- Intermittent ventilation duration cannot exceed its positive cycle interval.
- Simple winter electricity fields depend on observed electric heating. Unsupported simple-entry fuel mappings remain explicit warnings.
- No health/combustion observation is converted into an automatic diagnostic pass/fail.

## Persistence contract

- Database: `audit-app-audit-records`
- IndexedDB version: 1
- Audit record schema version: 1
- Object store: `jobs`, key path `id`; indexes on `updatedAt` and `status`.

The database name, schema, and code do not reference the map's localStorage key or Project format. No map snapshots/store are created during Phase 1A.

```ts
const repository = new IndexedDbAuditRepository();
const stored = await repository.create(createAuditJob()); // revision 1
stored.household.occupants = answered(0);
const next = await repository.save(stored); // revision 2
const reopened = await repository.get(next.id);
repository.close();
```

This is an API usage example, not code wired into the current map.

- `create` accepts revision-zero jobs and refuses existing IDs.
- `save` checks the supplied revision and original creation timestamp inside the same read/write transaction as the write. Exactly one of two writers with the same revision can win.
- Callers must retain the returned revision. A later UI should serialize its autosaves and handle conflicts explicitly, not repeatedly submit stale copies.
- Input is validated/copied before the asynchronous operation. Mutating the caller's object after invoking save cannot mutate the saved snapshot.
- A save resolves **only after transaction completion**, not request success.
- `get` returns null for a missing ID; storage failure is never represented as a missing record.
- `list` validates every stored record, including records missing indexed fields; corrupt records are not silently hidden.
- `delete` requires the expected revision and refuses changed records.
- `close` permanently closes that instance. Database version changes release its connection.

Errors reject with `AuditRepositoryError` and an explicit code: unavailable, blocked, closed, quota_exceeded, conflict, not_found, invalid_data, unsupported_schema, or storage_failure. There is no silent in-memory fallback. Future UI must display these errors and offer recovery; logging customer data or displaying a false Saved state is not acceptable.

### Migration policy

This is the first audit schema: the only authorized database migration creates version 1 from a new database. There is no previous audit schema to fabricate an upgrade from. Unsupported record/database versions fail closed and leave original data untouched. Future migrations must explicitly add a versioned transformation and tests before incrementing either version; they must not delete/reset the database on failure.

IndexedDB provides local persistence, **not** off-device backup or an offline application shell. Browser eviction/quota/private-mode restrictions still apply. No persistent-storage prompt, worker, sync outbox, authentication, or network submission is implemented here.

## Integration readiness without integrations

ServiceTitan metadata has separate environment/tenant/customer/location/job/appointment/project IDs. Snugg metadata has separate environment/company/account/program/job/alternate/stage IDs. Repeatable canonical IDs can be associated with opaque external record IDs through scoped mappings.

No credentials, endpoints, vendor enums, request payloads, adapters with fake success, or authentication code are present. Stage/status and sync metadata are distinct from local observations and completion. The future server-side adapters must validate confirmed mappings and resolve conflicts without silently overwriting field observations.

## Verification

```sh
npm test
npm run test:audit:types
npm run build
npm run lint
```

`npm test` uses the existing Node runner (Node 22.18+ or 24+, as already documented). `fake-indexeddb` is test-only; production uses native IndexedDB directly.

For native browser verification on a temporary local Vite origin, open the test helper's URL and run:

```js
const { runNativeRepositoryTests } =
  await import("/tests/helpers/auditRepository.contract.mjs");
await runNativeRepositoryTests();
```

The helper uses unique `audit-app-audit-records-test-*` databases, closes all test connections, and deletes only those databases in finally blocks. It never touches the production database. No test HTML entry or app screen is added.

Verified during implementation:

- 55 Node tests pass: 43 new foundation tests and all 12 original map tests.
- Strict audit type checks pass, including negative compile-time contracts.
- All 9 shared contract cases also pass against native browser IndexedDB on a separate local origin.
- A separate full-page reload recovered the saved draft/revision successfully.
- Browser test databases were removed; no service worker was registered on the test origin.
- Build passes with the same existing map JS/CSS output hashes as the Phase 0 baseline.
- New-module lint is clean; full lint retains the 27 existing map warnings.
- Focused coverage: approximately 96% lines, 89% branches across new domain/repository modules. This is test coverage, not a claim of full product/program validation.

The dependency installation also reported an existing high-severity development-only `source-map-js` advisory. Its locked version was not changed. Production dependency audit reported no vulnerabilities. No unrelated dependency upgrade was performed.

## Unresolved decisions and stop boundary

Before the relevant future phases:

1. Approve actual required-observation/completion profiles for the audit workflow and funding programs.
2. Clarify Total CAZ Dimension, First Runoff, replacement heat-pump DHW L/W units/meaning, and whether final attic storage area is existing or proposed.
3. Confirm cooling tonnage and tank-capacity quick selections; exact entry remains available.
4. Decide attic duct photo/evidence storage and workflow.
5. Verify Snugg write payloads, duct total-versus-outside mapping, EF/UEF scaling/bounds, CAZ write support and remaining fuel-specific utility conventions.
6. Verify ServiceTitan tenant scopes, field definitions and owner-versus-bill-to identity.
7. Separately approve the future document entry, PWA behavior and optional map integration boundary.

No item above was silently resolved with speculative defaults. **Phase 1B and later work remain paused pending explicit approval.**
