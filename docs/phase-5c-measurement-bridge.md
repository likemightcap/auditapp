# Phase 5C: Home Layout measurement bridge

Implements the approved bridge and conditioned-area/attic-geometry addendum.
No Building or Envelope forms, provider APIs, submission requirements, geometry
edits, or later phases are included. Phase 5B and Phase 5C were left uncommitted
for review and are included in the approved checkpoint before Phase 6.

## Entry points and data ownership

- [MapDataAdapter](../src/measurements/MapDataAdapter.ts):
  `extractMapMeasurements(savedLayout)` derives a canonical measurement snapshot.
- [MeasurementBridge](../src/measurements/MeasurementBridge.ts):
  `readJobMeasurements(repository, jobId)` reads the matching job, saved layout,
  and override settings in one IndexedDB transaction, then derives current
  measurements and effective audit values.
- [Contract](../src/measurements/model.ts): measurement/provenance types,
  optional override schema, and geometry-to-assembly links.
- [Repository](../src/repositories/IndexedDbAuditRepository.ts):
  `getMeasurementContext` and revision-checked `saveMeasurementSettings`.

There is deliberately no second mutable measurement cache. Every bridge read
uses the captured saved layout revision, including after reload, undo/redo,
import, or another tab's committed edit. Pointer previews and pending changes
are not sources. A read represents its transaction's snapshot, not a promise
that another tab cannot save afterward. Future forms should reread on return
from Layout, refresh/focus, or a revision notification, retaining overrides.
No new background polling or autosave side effect is introduced.

An unassociated job returns `map: null`, not another job's layout. Missing jobs,
malformed records, unsupported geometry values, and failed storage operations
reject explicitly rather than returning a successful-looking empty snapshot.

## Canonical output

The adapter exposes:

- `schemaVersion: 1`.
- Source job ID, layout document ID/revision/update time, source Project ID,
  adapter version, and calculation method/version.
- Conditioned area (`sq_ft`), conditioned volume (`cu_ft`), average ceiling height
  (`ft`), and the unchanged detailed map report.
- Attic Gross Flat, Storage, Deducted Storage, Net Flat, Slope, and Vault areas,
  all in `sq_ft`.
- Every attic rectangle's floor/object reference, original geometry/metadata,
  classification, raw footprint area, and map exclusion flag.
- Storage-to-Flat relationships, measured intersection areas, and issues.

References contain **both floor ID and object ID**; object IDs need not be
globally unique across floors. Floors never share a union or storage deduction.
The source layout revision identifies the exact geometry snapshot. Assembly
links can additionally retain the revision at which the link was made.

Measurement status is `valid`, `review_required`, or `unanswered`.
`valid` means usable under the existing map calculation and classification
rules, not independently field-verified. Every result explicitly identifies its
classification verification as `map_classification_unverified`.
For review-required results, numeric values remain available as diagnostic
measurements, but are **not** automatic effective audit values.

## Authoritative conditioned area

`conditionedArea.value` is exactly the existing
`calculateProjectMetrics(project).conditionedAreaFt2`. There is no replacement
formula, alternate floor classification, or changed wall/rectangle precedence.
The existing floor/object exclusions, footprint union, bumpouts, wall loops,
and rounding remain authoritative.

The original canonical `AuditJob.building.conditionedArea` is reserved for
explicit auditor observations/overrides. Reading or updating a layout does not
write a derived number into that field. Future Building forms should consume
the bridge's `conditionedArea.effective` value while showing the map source and
override separately.

Volume and average ceiling height are exposed as the existing map calculates
them, including its current height assumptions. They are not written into audit
fields. Average ceiling height is not assumed to be average wall height.

## Attic classifications and aggregation

The actual map stores the presets in rectangle labels: `FLAT`, `SLOPE`, `VAULT`,
and `STORAGE SPACE`. Labels are normalized for case/whitespace only. Arbitrary
custom labels are not guessed into categories. Levels use the existing
`floorPreset`/legacy name inference helpers.

The map has no parent-Flat ID on ordinary Storage Space rectangles. Its current
attic total unions non-excluded rectangles; it does not explicitly subtract
Storage Space from Flat. The adapter therefore:

1. Separates eligible Flat/Slope/Vault objects using the existing map exclusion
   flag (`metadata.unconditioned`, labeled "Exclude from total attic area" in
   the attic editor).
2. Measures each category's footprint union with the **existing**
   `calculateProjectMetrics` implementation. Read-only probes select a floor's
   rectangles and omit wall loops; they do not modify saved geometry or editor
   state. Exclusion is handled separately so raw per-object geometry is retained.
3. Measures Storage Space geometry independently, including its exclusion flag
   as metadata. Skipping a storage object in the map's total is not itself a
   subtraction from an overlapping Flat object's footprint.
4. Computes intersection using union identity:
   `area(Flat) + area(Storage) - area(Flat union Storage)`.
5. Deducts only Storage Space fully covered by the eligible Flat union on the
   same floor, with usable geometry. A storage object can span adjacent Flats;
   all intersecting source Flat IDs are retained without assigning insulation.
6. Unions all applicable Storage Space objects before deduction. Overlapping
   storage is deducted once.

`Net Flat = Gross Flat - Deducted Storage`.
`Storage Area` includes all mapped storage; it is **not** necessarily equal to
Deducted Storage. A future Flat note must display **Deducted Storage**, not all
storage.

Example:

| Source | Area |
| --- | ---: |
| Flat 1 | 600 sq ft |
| Flat 2 | 400 sq ft |
| Contained Storage | 100 sq ft |
| Slope | 250 sq ft |
| Vault | 175 sq ft |
| **Net Flat / Slope / Vault** | **900 / 250 / 175 sq ft** |

These are map footprint measurements, not inferred roof-plane surface areas.
No pitch multiplier, insulation thickness, or assembly material is invented.
The map's original overall attic total remains available separately in its
detailed report; it is not redefined by the adapter.

## Ambiguity and unresolved geometry

- **Partial Storage/Flat overlap:** preserve the complete storage and Flat
  areas and measured intersection. Do not assign a speculative deduction.
  Net Flat is review-required; an explicit override can still be effective.
- **Storage outside eligible Flat:** no deduction. This could be unrelated
  storage or a cutout already removed from the drawn Flat geometry. The map
  does not record enough intent to distinguish them; the informational issue
  says so. This avoids subtracting an existing hole a second time.
- **Overlapping same-category objects:** union once; per-object raw areas remain
  available and must not be summed naively.
- **Overlapping Flat/Slope/Vault categories:** retain each category's union and
  flag the involved categories for review. Do not assign the shared area to a
  category or present their sum as a resolved insulation total.
- **Nonpositive dimensions:** legacy map rounding can yield a footprint even
  for zero/negative dimensions. Preserve its numeric output, mark review
  required, and do not silently turn it into a valid zero or "correct" geometry.
- **Nonfinite/malformed values or coordinates outside safe cell-index numeric
  precision:** reject extraction explicitly. No map data is changed.
- **Rotated attic rectangles:** the existing footprint algorithm does not rotate
  rectangle footprints. Preserve the result but require relationship review.
- **Unclassified attic objects:** preserve geometry and require category review,
  rather than silently dropping the only source details.
- **No attic objects:** unanswered, not a fabricated measured zero. A fully
  deducted, valid Flat footprint is a genuine zero.
- **Grid precision:** containment uses the map's existing whole-foot cell union,
  rounding, and bumpout cell-center inclusion, not a new continuous polygon
  algorithm. Fractional boundaries and unusual imported geometry need auditor
  confirmation; no sub-cell accuracy is asserted.
- **Size limits:** the bridge inherits the map's cell-enumeration cost. Large
  imported footprints are not made cheap by this adapter; no new arbitrary
  geometry cap is imposed.

Any need for different geometry precision, pitch/surface measurement, explicit
storage parenting, or classification changes remains a separately approved map
change. None is made here.

## Overrides, effective values, and discrepancy reminders

`resolveArea` exposes the source map measurement, override, effective field,
and an optional informational discrepancy.

Precedence:

1. An explicit auditor override/observation.
2. Otherwise, a current valid map-derived measurement.
3. Otherwise, unanswered/manual entry.

Overrides use the canonical area/field-state model and `sq_ft` units:
exact, estimated, or range measurements; unanswered, unknown, not observed,
and not applicable remain distinct. Numeric zero is valid. Blank strings,
false, NaN, wrong units, and negative areas are never coerced to zero.
An explicitly selected unknown/not-observed/not-applicable observation is
preserved rather than silently replaced by the map.

- Building overrides use `withConditionedAreaOverride` and the existing audit
  repository `save`/revision conflict handling.
- Attic category overrides use `saveMeasurementSettings`.
- `restoreLayoutValue()` returns the unanswered override state. A future
  **Use Layout Value** action saves that state, then reads the latest map value.
- Changing the source layout never changes an override.

An exact/estimated override different from a valid map value yields a neutral
`severity: information` DTO and absolute difference, for example:
"Your entered area differs from the Home Layout calculation by 25 sq ft."
A range produces a reminder only when the map value falls outside that range;
the difference is to its nearest bound. No explanation is required.

These reminders have no completion/validation/submission rule and do not change
geometry. No red error UI or audit form is introduced in Phase 5C. Future forms
should render the DTO as a subtle informational note, not a blocking error.

## Insulation assemblies remain independent

Existing `AuditJob.envelope.ceilings` records retain independent assembly IDs,
coverage areas, framing, and arrays of insulation observations (material,
thickness, R-value, condition, coverage, notes).

`assemblyLinks` relate each ceiling assembly to a category and one or more
floor/object references in a saved layout revision. Multiple assemblies can
reference the same geometric category or object. Neither category area nor
insulation details are copied across assemblies, and coverage is not divided
automatically. A future Snugg Pro mapper can consume individual assembly
records rather than assume uniform insulation.

New/changed links must reference this job's current saved layout and existing
category objects/ceiling records. On later geometry changes, the read bridge
reports `layout_changed` or `reference_missing_or_changed`, retaining the link
and audit observations. Unchanged stale links do not block unrelated override
edits. Actual layout-history snapshots are not stored; old revisions identify
provenance, not an available time-travel API.

## Persistence and migration

IndexedDB `audit-app-audit-records` upgrades to **version 3**:

- Existing version 1 databases receive the layouts and measurement stores.
- Existing version 2 databases receive only `measurementSettings`.
- Existing job/layout records are not rewritten.
- AuditJob and LayoutDocument record schemas remain version 1.

`measurementSettings` is keyed by internal job ID and has its own schema version,
revision, and updated timestamp. It contains only attic overrides and assembly
links. Conditioned-area overrides are not duplicated there.

Writes snapshot input before asynchronous work, verify job ownership, and
compare settings revisions in a transaction. Concurrent writers cannot silently
overwrite each other. Failed transactions retain prior values; explicit retry
is possible. Deleting a job atomically removes its layout and settings.
No live external storage, credentials, or API integrations are involved.

Older version-2 builds cannot open a migrated version-3 database. Use the
current build rather than clearing site data or rolling back against migrated
records. The bridge adds no automatic map saving changes or navigation changes.

## Validation and review

The [measurement tests](../tests/mapMeasurements.test.mjs) cover authoritative
conditioned area reuse; all requested classification/storage/overlap cases;
zero, invalid and empty geometry; units/provenance; saved revision updates;
overrides and restoration; informational discrepancies; multiple assemblies;
job isolation; conflict/quota handling; migration preservation; and atomic
deletion.

The [native browser runner](../tests/runJobLayoutBrowser.mjs) also checks the
measurement bridge against real IndexedDB after a committed pointer drawing:
source calculation equality, a 25 sq ft override/reminder, restoration of the
layout value, an explicit unknown attic observation, and no layout-revision
change from override edits. Its existing tablet/autosave/navigation/standalone
matrix remains in place.

```sh
node --test --test-concurrency=1 tests/*.test.mjs
npm run test:audit:types
npm run build
npm run test:shell:build
```

No existing map component, drawing algorithm, stylesheet, or PWA file receives
a Phase 5C edit. The repository/schema code changes compiled JavaScript, but
original map CSS and protected source checks remain enforced. The Phase 5B
six-file integration changes are included in that checkpoint.

Final verification:

- **150 automated tests passed**, including all 129 prior tests and 21 new
  measurement tests.
- Strict audit/measurement types, shell/map types, targeted lint, both production
  builds, and protected source/CSS/PWA checks passed.
- Native Chrome bridge check: 224 sq ft map value, 249 sq ft override,
  informational 25 sq ft difference, restored 224 sq ft, preserved explicit
  unknown attic observation, unchanged source layout revision.
- The native tablet matrix passed at 1024 x 768, 768 x 1024, 1180 x 820, and
  820 x 1180 in both sidebar states, plus audit phone/desktop/keyboard-height
  checks, all job shortcuts, Back/Forward, and standalone compatibility.
- Existing bundle-size warning remains. No dependencies were added. Physical
  tablet/stylus testing is not claimed by desktop browser automation.
