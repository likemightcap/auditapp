# Phase 6 - Building Information

Phase 5B/5C was verified and committed as `aecb279` before this work. Phase 6
was subsequently verified and checkpointed as `7541976` before Phase 6B.
This report records the original Phase 6 behavior; see the
[Phase 6B refinements](./phase-6b-building-refinement.md) for subsequent changes.
No Phase 7 forms, APIs, authentication, company
administration, or server synchronization are implemented.

## Workspace

Open `/audit.html`, select a job, and choose **Building**. Four always-visible
icon tabs provide General, Configuration, Foundation, and Systems. Previous/Next
and save feedback stay outside the internally scrolling form. The existing
collapsible navigation, fixed viewport, property header, and Layout shortcut
remain in place.

- **General:** conditioned area, year built, wall height (8/9/10 ft or exact),
  length/width, floors above grade (including half-floor presets), basement
  inclusion, and the same occupants/bedrooms/bathrooms fields used by Job.
- **Configuration:** centralized home-type and orientation catalogs, independent
  shared-wall percentages, floor above garage/cantilever, and independent
  Garage Present with conditional capacity/area.
- **Foundation:** five shares, Other description, known total, and an explicit
  "Distribution fully accounted for" control.
- **Systems:** pool/heating/fuel, electrically heated hot tub, PV installation
  year/size/panels/orientation/pitch, cooking fuel, and suspected fuel leak.

There are no speculative equipment defaults. A saved hidden observation is
retained when its parent is changed to No or Unknown. Shared walls apply only
to the existing attached-building classifications. Pool fuel needs a present,
heated pool. Solar and garage details depend on their respective presence
fields. Garage presence is not inferred from living space above a garage.

## Saved-layout measurements and auditor control

The existing measurement bridge reads an atomic job/layout/settings snapshot.
It reuses the unchanged `calculateProjectMetrics().conditionedAreaFt2` through
the Phase 5C adapter. Building displays the valid result with **From Home
Layout**, square-foot units, and its saved revision. It does not write a second
copy into the audit record.

The canonical `building.conditionedArea` remains the auditor observation:

1. An explicit observation/override takes precedence.
2. With an unanswered override, use the current valid saved-layout value.
3. Missing, empty, or review-required geometry leaves normal manual entry
   available; it is never converted to zero. A genuinely valid map zero is
   displayed as zero.

Typing replaces the automatic display only when the auditor actually edits it.
Focus and raw draft text remain stable during saves. Clearing an override or
selecting **Use Layout Value** returns to the latest usable automatic value;
blank is not numeric zero. Explicit Unknown/Not observed/Not applicable remain
distinct observations rather than falling through to an automatic answer.

Differences are informational only. The verified example is a saved layout of
1,600 sq ft and a manual override of 1,645 sq ft: the effective value stays 1,645,
with a neutral 45 sq ft reminder. There is no completion or submission blocker,
explanation requirement, or source-geometry mutation.

Measurement reads refresh on mount, window focus, document visibility, and
BFCache restoration. Layout navigation flushes audit edits before departure;
Return To Job flushes map edits and restores the Building subsection and scroll
context. Source reads are request- and job-bound to prevent stale asynchronous
responses from appearing in another job. A read failure is explicit and
retryable, without clearing manual input.

Only conditioned area is mapped automatically. Wall height is not assumed to be
ceiling height; mapped floors are not above-grade floors; irregular geometry
does not imply a meaningful length/width pair. Orientation and other potential
measurements remain manual until a compatible, verified mapping is approved.
The attic aggregation, override, provenance, and multiple-insulation-assembly
contracts from Phase 5C are unchanged.

## Shared forms, observations, and persistence

Building reuses the Job `JobSession`, field bindings, controls, source ownership,
conflict review, and IndexedDB repository. Occupants, bedrooms, and bathrooms
use `/household/...` directly; there is no duplicate Building household object.
Edits made in either module appear in the other, survive successful save/reload,
and stay isolated by internal job ID.

Text edits save after leaving the field; selections queue the existing 350 ms
debounced save. In-flight saves preserve newer keystrokes by field generation.
**Saving**, **Saved locally**, and explicit error/retry feedback reflect actual
repository results. Revision conflicts require reviewing the latest record and
explicitly applying retained edits. Source-authoritative fields are enforced
read-only by the renderer and save layer, including the override-reset action.
The ServiceTitan source fixtures are simulations, not a live connection.

Unknown and contextual states are integrated into presets/catalog controls.
Ordinary numeric inputs expose contextual choices below, never a technical
state selector above the input. Existing measurement estimates/ranges are
preserved unless explicitly edited; edits become exact manual measurements.
Legacy lengths in inches display in feet. Pitch units are retained, and
degrees/rise-per-12 switches perform an explicit conversion rather than changing
the unit label alone. Unsafe conversions remain editable errors.

Validation uses the existing applicability architecture:

- Whole-number years from 1000 through the current year.
- Finite, nonnegative dimensions and applicable solar measurements.
- Whole-number panel counts and existing household integer constraints.
- Shared-wall and foundation shares between 0 and 100.
- Known foundation total cannot exceed 100. When explicitly marked fully
  accounted for, all five shares must be known, including explicit zeros, and
  total 100. Missing shares are never allocated automatically.
- Solar pitch in degrees is limited to 90; negative pitch is invalid.

Errors appear on blur/save rather than every keystroke. A negative area draft
does not crash measurement rendering. Invalid draft text is retained for
correction; it is not silently discarded or stored as a valid measurement.
Completion stays **Not configured** until an approved profile exists.

## Approved Garage Present migration

Audit record schema is now **2**; IndexedDB remains **3**. Reading a version-1
audit record adds an unanswered `building.garagePresent` in the decoded copy.
There is no inference from capacity, garage area, or floor-above settings.
Those existing observations are preserved. Reads do not rewrite stored bytes;
the normal revision-checked transaction persists schema 2 on the next save.
Unsupported/future or malformed records fail closed without modifying them.
IDs, revisions, field observations, household values, and layout references are
preserved. Layout and measurement-settings schemas are unchanged.

## Verification

- **164 automated tests passed**: the prior 150 plus 14 focused Building tests.
- Audit and shell strict TypeScript checks passed, including browser fixtures.
- Targeted lint passed with no warnings/errors.
- Both map and audit production builds passed. The existing large-map-bundle
  advisory remains; no dependency or bundling change was introduced.
- Source-protection verification passed: all six previously approved map seams,
  the rest of the map source, geometry, styling, PWA/manifest, and measurement
  implementation remain unchanged from their applicable baselines. Only the
  integration return-context DTO adds a Building subsection.
- Original map CSS hash remains
  `d25aff44034b7ec4218edae352487562d088c51859dcef386b15844e2151f935`.
  Map JavaScript is rebuilt because it imports the shared audit schema/migration;
  byte-for-byte JavaScript identity is not claimed.

Native Chrome checks cover real input, preset/exact entry, shared household
round trips, override/reset/reload, saved-layout revision updates, job isolation,
missing/empty/invalid/valid-zero layouts, read failure/retry, quota failure/retry,
explicit conflict review, conditional fields, foundation totals, managed-source
read-only behavior, and Return To Job subsection restoration.

The integrated runner also retains existing map pointer-preview exclusion,
committed-edit autosave, standalone compatibility, all active-job shortcuts,
Back/Forward navigation, and Job keyboard-viewport checks.

All four Building subsections were measured at **1024x768, 768x1024, 1180x820,
820x1180**, expanded and collapsed, plus phone, short keyboard-style, and desktop
sizes. Checks assert no document/horizontal form overflow, always-visible tabs
and fixed actions, at least 44 px controls, and at least 16 px input fonts.
Portrait/landscape screenshots use synthetic data.

### Reproduction

```sh
node --test --test-concurrency=1 tests/*.test.mjs
npm run test:audit:types
npm run test:shell:types
npm run build
npm run test:shell:build
```

The native browser runner requires a disposable Chrome profile with debugging
port 9237 and Vite on `127.0.0.1:5193`. It creates its own tab and uses only
synthetic jobs on that isolated origin:

```sh
BUILDING_SCREENSHOTS=/absolute/output/directory node tests/runJobLayoutBrowser.mjs
```

The runner clears only its test origin's PWA caches before testing, because Vite
development module URLs are not production content hashes. Existing review
storage is not touched. On an older development preview, stale service-worker
caches may require clearing **Cache Storage only**, not IndexedDB or site data.
Production documents use content-hashed assets. No standalone PWA behavior was
changed.

## Changed-file inventory

New production files:

- [BuildingInformation.tsx](../src/audit-shell/building/BuildingInformation.tsx)
- [ConditionedArea.tsx](../src/audit-shell/building/ConditionedArea.tsx)
- [Building bindings](../src/audit-shell/building/fields.ts)
- [useBuildingLayout.ts](../src/audit-shell/building/useBuildingLayout.ts)
- [Building styles](../src/audit-shell/building/building-information.css)
- [Shared bindings](../src/audit-shell/fields/bindings.ts)
- [Shared session controls](../src/audit-shell/fields/SessionControls.tsx)

Modified production files:

- [AuditShell.tsx](../src/audit-shell/AuditShell.tsx)
- [SubsectionNavigation.tsx](../src/audit-shell/SubsectionNavigation.tsx)
- [AuditFieldInput.tsx](../src/audit-shell/fields/AuditFieldInput.tsx)
- [InputControls.tsx](../src/audit-shell/fields/InputControls.tsx)
- [fieldInput.ts](../src/audit-shell/fields/fieldInput.ts)
- [Shared control styles](../src/audit-shell/fields/field-controls.css)
- [JobInformation.tsx](../src/audit-shell/job-info/JobInformation.tsx)
- [JobSession.ts](../src/audit-shell/job-info/JobSession.ts)
- [Job bindings/registry](../src/audit-shell/job-info/fields.ts)
- [useJobSession.ts](../src/audit-shell/job-info/useJobSession.ts)
- [Audit model](../src/domain/audit/model.ts)
- [Input presets](../src/domain/options/inputPresets.ts)
- [Applicability](../src/domain/validation/applicability.ts)
- [Validation](../src/domain/validation/validateAudit.ts)
- [Return navigation](../src/layout/navigation.ts)
- [Audit migrations](../src/repositories/auditMigrations.ts)

New tests:

- [Building unit/integration tests](../tests/buildingInformation.test.mjs)
- [Native Building browser scenarios](../tests/helpers/buildingBrowserChecks.mjs)
- [Isolated browser fixture/recovery helpers](../tests/helpers/building.browser.ts)

Updated test/configuration files:

- [Audit model tests](../tests/auditModel.test.mjs)
- [Field control tests](../tests/auditFieldControls.test.mjs)
- [Field refinement tests](../tests/auditFieldRefinement.test.mjs)
- [Native layout/browser runner](../tests/runJobLayoutBrowser.mjs)
- [Source/build protection](../tests/verifyShellBuild.mjs)
- [Browser fixture entry](../tests/helpers/auditJobs.browser.tsx)
- [Browser fixture repository](../tests/helpers/auditJobs.repository.ts)
- [Source ownership fixture](../tests/helpers/fieldOwnership.fixture.ts)
- [Shell TypeScript scope](../tsconfig.audit-shell.json)
- [README](../README.md) and this report.

## Remaining boundaries

Unsaved drafts are in-memory only: wait for **Saved locally** before reloading or
closing. Cross-tab measurement refresh happens on focus/visibility rather than
continuous live subscription. Manual imported estimates/ranges remain readable
and preserved, but this phase offers exact-value editing rather than a new
range editor. Physical iPad/Safari hardware testing was not performed; the
reported viewport checks used native desktop Chrome emulation. Later audit
forms and completion/submission policies remain outside this phase.
