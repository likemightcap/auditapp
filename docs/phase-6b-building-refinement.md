# Phase 6B - Building controls and layout automation

## Status and scope

Phase 6 was reviewed, tested, built, and checkpointed as `7541976` before
implementation. Phase 6B remains **uncommitted for review**. No Envelope,
HVAC, Testing, API, authentication, company administration, or Phase 7 work
is included.

Final UI polish is included in this uncommitted phase. It changes presentation
only; the calculation, validation, measurement bridge, and autosave sources are
protected with additional baseline hash checks.

The pre-implementation inspection separated directly reusable measurements,
isolated new calculations, and unsafe inferences. Two narrow changes were
explicitly approved:

- Preserve the existing garage-area field as **Garage footprint area** and
  add a distinct **Floor area above garage** field.
- Export the existing `conditionedRectangleCells` helper without changing its
  body, callers, or drawing behavior.

## Controls and presentation

- Removed persistent **Enter a value** observation-state dropdowns. A compact
  secondary `...` action retains Unknown, Not observed, Not applicable, and
  Clear observation where technically relevant. Actions are opt-in, not added
  to every field. Ordinary year controls have no separate three-dot menu.
- Building wall height uses **8 / 9 / Other / Exact** entry shortcuts.
  Floors above grade uses **1 / 1.5 / 2 / 2.5 / 3 / Other / Exact**.
- Front direction uses an eight-direction compass. Basement inclusion uses
  Yes/No, with special observation states in the secondary action.
- Garage capacity offers **1 Car / 2 Cars / 3+ Cars / Other**. The final
  action opens exact numeric entry; it does not pretend an unspecified 3+
  is an exact count of three.
- Year built uses **century/range -> decade -> year**, with optional exact
  entry. The existing valid range, 1000 through the current year, is retained.
  Future years are rejected. This is a year picker, not a calendar date field.
  Exact entry and observation actions are inside the picker, leaving one
  primary control in the normal form.
- Foundation shows Basement, Crawlspace, and Slab side by side, with
  Frame floor and Other in secondary details. The total and remaining share
  are calculated; there is no editable "fully accounted for" selector.
- All four subsection tabs remain visible and wrap rather than becoming a
  scrolling strip. Footer Previous/Next buttons are optional shortcuts to
  the same visible tabs, not overflow controls.
- The shell, property header, navigation, and save footer remain fixed.
  Only the workspace scrolls. Buttons retain 44px targets and editable input
  text remains at least 16px. The existing Job controls are unchanged unless
  explicitly opting into the new Building presentation.

## Map-derived fields

Measurements are calculated from the current **saved** job-linked layout.
They are not copied into canonical manual-observation fields.

| Building value | Source and behavior |
|---|---|
| Conditioned area | Existing authoritative map total and existing Building consumer, unchanged |
| Average wall height | Existing conditioned-volume / conditioned-area ceiling mean, presented as a suggestion, not a verified exterior-wall measurement |
| House width and length | Conditioned footprint bounds per contributing floor; maximum width and maximum length selected independently |
| Basement included in conditioned area | Yes only with explicit conditioned Basement geometry contributing to the map area |
| Front direction | Existing **Front Door Orientation** project setting, whose UI/report semantics were verified |
| Garage footprint area | Union of supported unconditioned Garage rectangles within each level, then sum across levels |
| Floor area above garage | Intersection of garage footprint with conditioned geometry on a uniquely identified, immediately adjacent numbered upper level |
| Foundation shares | Classified foundation footprint coverage divided by the mapped foundation footprint, with complete-coverage and conflict checks |

Each derived field retains its original value, units, contributing object/floor
IDs, status, explanation, layout ID/revision, and calculation provenance.
These details remain internal. Normal forms show compact source notes without
revision numbers, calculation identifiers, or expandable source panels.
Building calculations use `home-layout-conditioned-cells-building-v1`.
Per-floor geometry and garage relationships remain available; results are not
reduced to totals alone. The existing conditioned-area and attic measurement
contracts remain intact.

### Geometry, dimensions, and units

- Reuse the map's one-foot conditioned rectangle-cell union, rounding, and
  existing bumpout inclusion behavior. Respect per-object and whole-floor
  exclusions. No second conditioned-area formula was introduced.
- Dimensions are in feet; areas are square feet; foundation shares are
  percentages. Canvas X supplies width/frontage and Y supplies length/depth.
  Compass orientation does not rotate stored geometry.
- Maximum width and length may originate on different levels. Per-floor
  details identify their source instead of presenting a fabricated single
  floor.
- Simple irregular/L-shaped bounds are suggestions, with their limitations
  disclosed. U/reentrant shapes, disconnected regions, rotation, invalid
  geometry, wall-loop ambiguity, and overlapping contradictory conditioning
  require review rather than automatic dimensions.
- Existing wall-loop area precedence is preserved. Rectangle bounds are not
  substituted for wall-loop geometry when deriving dimensions.
- The existing map engine does not treat an unconditioned rectangle as a
  subtraction mask for a different overlapping conditioned rectangle.
  This phase does not change that algorithm. Such conflicting conditioning
  prevents the new affected fields from being supplied automatically.

Snugg's [length/width guidance](https://support.snuggpro.com/en/articles/8178961-measuring-the-length-and-width-of-a-home)
uses conditioned-space dimensions and describes an additional adjustment for
U-shaped homes. That adjustment is not invented here. Its
[exterior wall guidance](https://support.snuggpro.com/en/articles/8179358-exterior-wall-systems)
also distinguishes the inputs used in exterior-wall estimates. No Snugg API
or speculative export mapping is implemented.

### Basement and orientation limitations

An absent Basement object is not proof of no conditioned basement. An
unconditioned Basement or Crawlspace is not affirmative conditioned-Basement
evidence. The adapter therefore never guesses **No** from missing data;
the auditor can select it explicitly.

Front direction reuses the established Front Door Orientation setting.
The map's existing default is south; the source note asks the auditor to confirm
that setting. A stored setting is not evidence that somebody verified it.

### Garage relationships

Garage footprint is not the same quantity as conditioned floor above it.
The adapter unions duplicate/overlapping garage footprints within a level and
intersects them with actual upper-floor conditioned cells, preserving partial
overlaps and relationship IDs.

Automatic adjacency requires unique explicit FIRST_FLOOR -> SECOND_FLOOR or
SECOND_FLOOR -> THIRD_FLOOR presets. It assumes their shared canvas coordinates
are physically aligned. Missing levels, duplicate levels, split-level/elevation
uncertainty, skipped levels, attic adjacency, and ambiguous geometry are not
guessed. A verified nonintersection can be zero; a missing upper level is
unanswered/review, not an automatic zero.

### Foundation denominator and classifications

Foundation calculation requires one explicit foundation level and one explicit
first floor. Its denominator is the union of first-floor conditioned cells and
conditioned foundation-level cells, not the sum of all stories.

Basement, Crawlspace, and Slab classification cells are intersected with that
footprint. Duplicate same-category cells count once. Cross-category conflicts,
unclassified objects intersecting the footprint (including overlays),
incomplete coverage, and ambiguous geometry prevent automatic shares.
Classified, conflicting, unclassified, and total footprint areas are retained.

Slab 100% requires explicit complete slab coverage. Absence of a basement
never implies slab. Frame/Other zeros are supplied only when the supported
classifications cover the complete footprint without conflicts. Otherwise
manual observations remain necessary.

## Overrides, saving, and validation

Effective values follow this order:

1. An explicit canonical auditor observation/override.
2. A current usable map result when the canonical field is unanswered.
3. Unanswered/manual entry when no usable result exists.

Zero, false, Unknown, Not observed, and Not applicable are preserved, not treated
as empty. Empty numeric text is never converted to zero. Selecting an automatic
preset explicitly establishes an override, even if its value currently equals
the map. **Use Layout Value** clears that override without changing geometry.

Differences are neutral informational reminders, combined with the compact source
note instead of a separate information box. They do not require a reason,
change the chosen value, or block completion. Suggested measurements remain
visibly identified as suggestions.
Wall height specifically shows the Home Layout **average ceiling height**
suggestion without calling the difference an error or displaying a discrepancy.

The shared formatter displays whole square feet/Btu/h and up to one decimal
for length, height, percentages, temperatures, and R-values, omitting trailing
zeros. Source readouts use thousands separators. Other Building numeric inputs
use the shared decimal convention; years remain unformatted year values.
Manual numeric inputs reveal exact stored precision on focus and keep raw text
while editing. Ranges, managed readouts, and conflict-review text use the same
formatter. No formatting operation writes to the model.

Differences at or below half a displayed increment, with floating-point
allowance, do not produce a discrepancy note. The manual override and reset
action are still retained. Foundation display sums original shares before
formatting once, avoiding cumulative and double rounding. Existing validation
is unchanged and does not use rounded UI values.

Foundation consistency is separate from map discrepancy: invalid percentages,
a total above 100%, or an inconsistent retained legacy complete declaration
can block an edit. Validation uses the combined effective foundation values
on a temporary snapshot; derived values are not persisted as manual answers.
Future consumers should use the measurement bridge/effective-foundation helper
for this same distinction.

Existing JobSession behavior is preserved: text edits settle at blur, selections
use serialized debounced autosave, revisions protect against silent overwrite,
and failures preserve drafts for retry. Source-owned fields remain read-only.
Drafts are tab-local until **Saved locally**.

Saved layout values refresh on existing focus/visibility/return behavior.
This is not a continuous cross-tab subscription. A new map revision never
silently discards an intentional override. Completion remains honestly
**Not configured**; no new completion policy is invented.

## Record compatibility

Audit record schema is now **3**. IndexedDB database version remains **3**;
these are independent version numbers. Layout and measurement-settings schemas
are unchanged.

Lazy record migrations preserve schema-1 and schema-2 records. The existing
`garageArea` value remains the footprint observation. New
`floorAboveGarageArea` starts unanswered; it is not populated by copying garage
footprint. Reading a legacy record does not rewrite its stored bytes. A normal
revision-safe save writes the current schema.

## Changed files

New implementation:

- [BuildingMeasurements.ts](../src/measurements/BuildingMeasurements.ts)
- [BuildingBridge.ts](../src/measurements/BuildingBridge.ts)
- [DerivedBuildingField.tsx](../src/audit-shell/building/DerivedBuildingField.tsx)
- [YearInput.tsx](../src/audit-shell/fields/YearInput.tsx)
- [measurementFormatting.ts](../src/audit-shell/fields/measurementFormatting.ts)
- [LayoutSourceNote.tsx](../src/audit-shell/fields/LayoutSourceNote.tsx)

Updated Building and shared controls:

- [BuildingInformation.tsx](../src/audit-shell/building/BuildingInformation.tsx),
  [Building fields](../src/audit-shell/building/fields.ts),
  [Building styles](../src/audit-shell/building/building-information.css),
  [ConditionedArea.tsx](../src/audit-shell/building/ConditionedArea.tsx) (presentation only)
- [AuditFieldInput.tsx](../src/audit-shell/fields/AuditFieldInput.tsx),
  [InputControls.tsx](../src/audit-shell/fields/InputControls.tsx),
  [Field styles](../src/audit-shell/fields/field-controls.css),
  [fieldInput.ts](../src/audit-shell/fields/fieldInput.ts),
  [SessionControls.tsx](../src/audit-shell/fields/SessionControls.tsx)
- [JobSession.ts](../src/audit-shell/job-info/JobSession.ts),
  [Job field editing/validation](../src/audit-shell/job-info/fields.ts)

Updated model, persistence, and measurement wiring:

- [Audit model](../src/domain/audit/model.ts),
  [Presets](../src/domain/options/inputPresets.ts),
  [Applicability](../src/domain/validation/applicability.ts),
  [Record migrations](../src/repositories/auditMigrations.ts)
- [Measurement model](../src/measurements/model.ts),
  [MapDataAdapter.ts](../src/measurements/MapDataAdapter.ts),
  [MeasurementBridge.ts](../src/measurements/MeasurementBridge.ts)
- [Map calculations](../src/utils/calculations.ts): **export keyword only**

Tests and documentation:

- New [buildingRefinement.test.mjs](../tests/buildingRefinement.test.mjs)
- New [measurementDisplay.test.mjs](../tests/measurementDisplay.test.mjs)
- Updated [buildingInformation.test.mjs](../tests/buildingInformation.test.mjs),
  [Browser fixtures](../tests/helpers/building.browser.ts),
  [Browser checks](../tests/helpers/buildingBrowserChecks.mjs),
  [Build/source protection](../tests/verifyShellBuild.mjs)
- [README](../README.md), [Phase 6 checkpoint report](./phase-6-building-information.md),
  [Permanent tablet standards](./tablet-application-architecture.md), this report

## Verification

- **187 automated tests passed**, including all existing map/audit tests,
  15 Building refinement tests, and eight final measurement-display tests.
- Audit and shell strict TypeScript checks passed.
- Targeted lint passed; whitespace/diff check passed.
- Both map and audit production builds passed. The existing map bundle-size
  advisory remains; it is not a build failure.
- Native Chrome browser regression passed: 52 Building viewport/subsection
  checks, all four required tablet sizes with expanded/collapsed navigation,
  plus phone, desktop, and short-height coverage.
- Browser checks include open year-picker and observation-menu bounds,
  old/current/future-year behavior, effective defaults, equal-value override
  confirmation, map changes, observation states/reset, garage overlap,
  mixed foundation validation, reload, failed-save recovery, and job isolation.
  Final polish also checks raw precision after focus/blur, unrelated saves and
  reload, no implicit rounded overrides, neutral ceiling suggestions, hidden
  revision details, year observation actions, and discrepancy suppression.
- Existing native map pointer/autosave, preview-exclusion, Return to Job,
  navigation/history, and standalone scenarios also passed.
- Screenshots captured at 1024x768 and 768x1024, plus the open portrait
  year picker, using synthetic test jobs in an isolated browser profile.

Reproduction:

```sh
node --test --test-concurrency=1 tests/*.test.mjs
npm run test:audit:types
npm run build
npm run test:shell:build
git diff --check
```

The native browser runner is
[runJobLayoutBrowser.mjs](../tests/runJobLayoutBrowser.mjs). It requires an
isolated Vite server on 5193 and disposable Chrome with CDP on 9237. Do not run
fixture seeding on the user review origin.

No physical iPad, Safari, stylus, or real-device touch session was performed.
Chrome viewport checks complement, rather than replace, hardware testing.

## Map protection and preview

The only modified existing map file is
[calculations.ts](../src/utils/calculations.ts), with the approved export keyword.
Source protection verifies the helper body and the rest of the original file
exactly, frozen job-layout integration, original map CSS, and protected PWA files.
The conditioned-area component's presentation is now intentionally updated;
its resolver, adapter, calculation sources, validation, and autosave remain
protected with additional hashes.

Drawing/geometry algorithms, gestures, floor controls, styling, standalone
entry, and map save/return behavior are unchanged. Rebuilt map JavaScript bytes
can change because it imports shared audit schema code; identical JS bytes
are not claimed.

- Audit preview: <http://127.0.0.1:5191/audit.html>
- Standalone map: <http://127.0.0.1:5191/>
- Open an existing job and select **Building**; its Layout shortcut remains
  job-specific.

If a development preview serves stale un-hashed modules through an old map
service-worker cache, clear only that development origin's **Cache Storage**
and reload. Do not delete IndexedDB or all site data. Production assets remain
content-hashed; protected PWA behavior was not changed to solve development
caching.

Phase 6B is ready for review. Phase 7 has not begun.

The [permanent measurement display standards](./tablet-application-architecture.md#permanent-measurement-display-standards)
apply to Building and future Envelope, HVAC + DHW, Testing, and Review Audit.
