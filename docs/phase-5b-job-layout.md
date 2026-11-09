# Phase 5B: job-linked Home Layout

Phase 5 refinements were checkpointed in `39337a5` before implementation.
Phase 5B was left uncommitted for review and is included in the approved
Phase 5B/5C checkpoint before Phase 6. No later audit modules,
provider APIs, authentication, company administration, or measurement writes
are implemented.

Follow-up: [Phase 5C](./phase-5c-measurement-bridge.md) adds the saved-layout
measurement bridge and database version 3. The version 2 storage description
below records the Phase 5B implementation; its navigation and autosave behavior
remain unchanged.

## Documents and operating modes

- Audit entry: `/audit.html`.
- Standalone map: `/` or `/index.html`, with the original manual Save/Load,
  project naming, drawing tools, floor controls, styling, and PWA startup.
- Job map: `/index.html#/audit-layout/<encoded internal AuditJob ID>`.
  The map is not embedded inside the audit document.
- Job mode mounts an editor only after loading a real audit and validating its
  associated snapshot. Missing jobs, unsupported/corrupt snapshots, and invalid
  routes show an error, never a fallback drawing or an empty replacement save.
- A hash change cannot retarget a mounted editor's storage identity. Unsaved
  work blocks the change; a clean change reloads through the validation gate.
  Browser history restoration also reloads clean map documents before reuse.
- No localStorage map is read or attached. Project names, addresses, imported
  project IDs, and external integration IDs never determine job ownership.

## Storage and migration

The existing `audit-app-audit-records` IndexedDB database upgrades from version
1 to 2. Existing `jobs` records and indexes are preserved without rewriting
their fields. Fresh databases receive both stores. `AuditJob.schemaVersion`
remains 1.

The `layouts` store has an `id` key and a unique `jobId` index. Its envelope:

| Property | Meaning |
| --- | --- |
| `schemaVersion` | Layout envelope version, currently 1 |
| `id` | Stable layout document ID |
| `jobId` | Immutable owning internal audit ID |
| `revision` | Optimistic concurrency revision |
| `createdAt`, `updatedAt` | UTC storage timestamps |
| `project` | Existing map Project shape, including all floors and active floor |

`AuditJob.layoutReference.snapshotId` identifies this stable document, not an
immutable historical revision. `originalProjectId` retains the project ID at
initial association as provenance, not as the ownership key.

The first meaningful committed map change creates the layout and associates
the job in one transaction covering both stores. It increments the audit
revision without changing customer/property observations. Later layout saves
increment only the layout revision. Job deletion removes its layout in the
same transaction. Ordinary audit saves cannot replace the association.

All layout reads/writes cross-check the actual job association. Transactions
reject stale revisions, duplicate first creation, missing jobs, quota failures,
and malformed data. Success is reported only after transaction completion.
Opening an empty layout and canceling its initial modal creates no document.

Older application builds that open database version 1 cannot open a migrated
version 2 database; they fail with an explicit unsupported-version error.
Do not roll back to those builds against migrated data or clear browser storage
to resolve an error. Portable JSON exports remain advisable backups.

## Committed-state autosave

[LayoutSession](../src/layout/LayoutSession.ts) owns the serialized save queue.
It debounces committed project changes by 350 ms and drains edits arriving
during an in-flight save. The existing reducer remains unchanged.

[useLayoutActivity](../src/layout/useLayoutActivity.ts) reads the editor's
existing pointer/edit-session/modal boundaries, including PDF export. It does
not alter gesture handling, intermediate geometry, or commit/cancel behavior.
While a boundary is active, the last committed snapshot remains the only
saveable snapshot. Cancel restores the existing reducer snapshot; undo and
redo become normal persisted committed changes. Temporary PDF floor traversal
is excluded, and the original active floor is restored.

The existing header's level label shares a compact save-status control:
Not started, Editing, Saving..., Saved locally, or Save failed. Selecting it
opens save details and retry guidance without resizing the canvas.

Errors retain the drawing in memory. Retry uses the same expected revision:
it cannot silently overwrite a newer layout. On a conflict, export the local
drawing with **Save**, then explicitly reload the latest version; there is no
automatic geometry merge or force-overwrite action.

## Navigation and labeling

The persistent job header exposes Layout on every real active-job screen.
Dashboard, sidebar, section navigation, and the Layout workspace use the same
guarded transition. Application-level screens and preview/missing jobs cannot
launch linked mode.

Before leaving, the audit shell blurs the active field and flushes every dirty
Job session visited in that tab. Invalid fields, revision conflicts, or storage
failures block navigation and retain drafts. A location change during the flush
also aborts departure rather than opening a different job unexpectedly.

The shell stores a validated, tab-local return context under
`audit-app-layout-return-v1`: job ID, allowlisted section/subsection, and internal
scroll position. It stores no arbitrary URL and constructs all destinations
from known internal routes.

Both expanded and collapsed **Return To Job** controls require the current
edit to be finished/canceled and the save queue to finish successfully.
They restore the previous audit section, Job subsection, and feasible scroll
position. Missing or mismatched context falls back to that job's dashboard.
Malformed/unavailable session storage is surfaced, with an explicit
save-and-return-to-dashboard recovery option.

In job mode:

- The initial action is **START LAYOUT**.
- The initial modal shows read-only **JOB** and the existing **LEVEL** selector.
- The label is canonical address line 1, city, and uppercase state, joined with
  hyphens; unavailable parts are omitted. An entirely absent address is labeled
  "Address not entered", not assigned a fabricated identity.
- Project renaming is unavailable. The map's display/export name is derived
  when the job opens, not another editable customer address.
- Floor preset defaults, floor copying, conditioning behavior, and original
  drawing defaults are unchanged and are not verified audit measurements.

## Import, export, and PWA

JSON Save retains the existing portable Project format. Linked-mode Load
validates required shape, finite geometry, supported types, IDs, wall endpoint
references, active floor, and Cape Cod geometry before replacing anything.
Unknown structural properties fail explicitly instead of being silently dropped.
Compatible primitive metadata and legacy optional floor properties are retained.

Load flushes prior work and asks for replacement confirmation. Cancellation
does not replace the drawing. An accepted import retains the current job and
layout document IDs, regardless of the imported Project ID. Import failures
show their cause and retain the current editor. Standalone import behavior is
unchanged. PDF generation and manual export algorithms are unchanged.

The original service-worker file, manifest, and standalone reload behavior are
unchanged. Job documents do not automatically reload on `controllerchange`;
they pick up updates on the next document navigation. This prevents a worker
update from discarding local job-mode edits. Browser Back/Forward cache
restoration is handled separately from worker updates.

## Protected map boundary

Only these existing map files change:

| File | Integration-only purpose |
| --- | --- |
| [main.tsx](../src/main.tsx) | Validated operating mode and worker reload guard |
| [App.tsx](../src/App.tsx) | Optional context, status, initial action/modal wiring |
| [EditorContext.tsx](../src/state/EditorContext.tsx) | Controlled hydration and project observation |
| [Workspace.tsx](../src/components/Workspace.tsx) | Read-only observation of existing interaction/edit boundaries |
| [LeftToolbar.tsx](../src/components/LeftToolbar.tsx) | Guarded import/return, job naming, PDF activity boundary |
| [LevelModal.tsx](../src/components/LevelModal.tsx) | Job-mode labels and read-only job display |

The build check pins the original map CSS hash and compares protected source,
assets, and PWA files to `39337a5`, excluding only the six approved seams.
No drawing reducer, geometry/calculation helper, map stylesheet, or tool
definition changed.

Original pre-integration JavaScript SHA-256:
`9d38cdbbfaa8ece3bd2b8d0eef2915032a23e6e1145a6aef5eb8d2c35ef09af5`.
It intentionally changes with the integration. Original map CSS SHA-256 remains
`d25aff44034b7ec4218edae352487562d088c51859dcef386b15844e2151f935`.

## Verification

Commands:

```sh
node --test --test-concurrency=1 tests/*.test.mjs
npm run test:audit:types
npm run build
npm run test:shell:build
```

Final implementation verification: **129 tests passed**, including the original
12 map tests; audit/shell/map TypeScript checks and both production builds
passed. The protected-source/CSS/PWA check and targeted integration lint passed.
The existing map bundle-size warning remains; no dependencies were added.

The new [layout tests](../tests/jobLayout.test.mjs) cover real v1 migration,
transaction rollback, concurrent association, job isolation, revision rejection,
reopening multi-floor snapshots, valid/invalid legacy imports, commit/cancel,
undo/redo, serialized/debounced autosave, retry, focused audit flushing, safe
return routes, and standalone-only worker reload policy.

[Native Chrome checks](../tests/runJobLayoutBrowser.mjs) use a disposable browser
profile with remote debugging on `127.0.0.1:9237`, and Vite on the isolated
origin `http://127.0.0.1:5193`. They never seed the review origin.
With both running, execute `node tests/runJobLayoutBrowser.mjs`.
Optionally set `LAYOUT_SCREENSHOTS` to an existing output directory.

Tablet matrix: 1024 x 768, 768 x 1024, 1180 x 820, and 820 x 1180, with both
sidebar states. Checks include no document overflow, header fit, visible/touchable
Return controls, all eight audit tabs, and the persistent Layout shortcut.
Audit checks additionally cover 390 x 844, 1440 x 900, and 768/390 x 360 keyboard
viewports. Compact-height audit chrome and a four-column tab grid leave usable
field space without introducing arrows or horizontal tab scrolling.

Interactive browser checks additionally exercised quota failure/blocked return/
retry, conflicting writers, confirmed and canceled JSON replacement, actual JSON
and PDF blob generation, multiple floors, undo/redo, and a synthetic worker
controller-change event while unsaved data was retained.

## Future measurement bridge (design only)

All proposals below require auditor confirmation, a verified source layout
revision, units, provenance, scope/completeness checks, and an explicit
conflict review before replacing any existing audit observation. No automatic
transfer or derived Building/Envelope form implementation exists in Phase 5B.

| Source | Units / calculation | Potential destination | Reliability and required confirmation |
| --- | --- | --- | --- |
| `conditionedAreaFt2` | ft2; existing wall-loop/rectangle aggregation | `building.conditionedArea` | Confirm all relevant levels, conditioning, exclusions, and footprint completeness |
| `volumeFt3` | ft3; existing ceiling integration or wall-loop area x height | `building.conditionedVolume` | Depends on verified heights, ceiling types, and conditioned geometry; defaults are not observations |
| `averageCeilingHeightFt` | ft; volume / area | No direct average-wall-height mapping | Ceiling height and wall height are not equivalent; require a separate approved rule |
| `project.orientation` | Cardinal direction | `building.orientation` | Map front-door orientation needs field confirmation; never assume the initial S default is measured |
| Window/door report counts, areas, and facing | Count, ft2, cardinal direction; dimensions x dimensions | `envelope.windows` / `envelope.doors` | Confirm dimensions, opening type, grouping, and wall association; glazing/U-factor/SHGC cannot be inferred |
| Skylight entities | Dimensions in ft; potential area calculation | `envelope.skylights` | Not a dedicated verified report mapping; confirm roof-plane versus projected area and orientation |
| `totalAtticAreaFt2` | ft2; existing attic footprint cell calculation | Future attic/ceiling measurements | Not automatically storage area, insulated surface area, or a specific ceiling assembly |
| Foundation label totals | ft2; rectangles labeled BASEMENT/CRAWLSPACE/SLAB | `envelope.foundations[].area` | Labels are classification hints only; verify conditioning, boundaries, and foundation type |
| Per-floor footprint and floor presets | ft2/count; possible bounds/level classification | House dimensions and above-grade floor count | Irregular footprints, split levels, attics and basements need explicit rules; no bounding-box default |
| Overhang / over-unconditioned reports | ft2; existing duplicate-floor baseline comparison | Future floor/envelope assembly review | Footprint differences do not establish thermal boundaries, insulation, or opening overhang depth |
| Wall segments | ft; geometric lengths | Future wall/foundation lengths | Does not establish exterior adjacency, net wall area, height, or construction; require classification and field measurements |

## Remaining limitations

- Local browser storage only: no cloud backup, cross-device sync, authentication,
  or tenancy guarantees. Clearing site data removes local jobs and layouts.
- The latest committed snapshot is durable. Unfinished edits and edits still
  within a pending save can be lost on abrupt browser/OS termination. Beforeunload
  warnings are best-effort; use explicit Return and portable JSON backups.
- Undo/redo history, tool selection, camera position, and open map dialogs remain
  session-only, as with the original manual JSON workflow. Active floor is saved.
- Return context is tab-local and consumed on restoration; unavailable context
  cannot reconstruct a prior subsection. Closed note accordions/focused inputs
  are not reconstructed automatically.
- Full offline-first audit asset provisioning is not added. Initial access to
  uncached documents/assets requires connectivity; existing worker fallback
  behavior is unchanged.
- Desktop browser automation does not certify physical iPad/Android keyboard,
  stylus, or multi-touch hardware behavior. The associated algorithms and event
  handlers remain unchanged; physical device checks are still recommended.
