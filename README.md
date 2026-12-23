# Home Audit Beta v0.1.0

Open [Home Audit](https://likemightcap.github.io/auditapp/) for My Jobs.
The direct audit link is [audit.html](https://likemightcap.github.io/auditapp/audit.html).
[Standalone Home Layout](https://likemightcap.github.io/auditapp/index.html) remains
available, and the Layout button inside each job opens that job's saved map.
GitHub Actions builds both entries from `main` with `npm ci` and publishes `dist`
to the existing GitHub Pages site.

On iPad Safari, use Share > Add to Home Screen. On Android Chrome, use the
browser menu > Install app or Add to Home screen if offered. To test persistence,
create a synthetic job, edit and save a field, then close and reopen in the same
browser or installed app. My Jobs should show the saved job. For updates, finish
editing, close all open app tabs/windows (including Home Screen instances), and
reopen online; consult the repository's Pages workflow for the latest release.
The service worker does not force open tabs to reload. Full offline operation is
not guaranteed.

Jobs, layouts, notes and photos are stored locally in the browser. There is no
cloud sync, authentication, or automatic GitHub backup. The public beta is for
synthetic test data only. Camera capture and PDF viewing/downloads depend on
device and browser support.

## Home Layout 3D experiment

On `codex-experiment`, open a map and choose **3D Model** in the Home Layout
header. [Viewer controls, model assumptions and developer checks](./docs/home-layout-3d.md)
cover both standalone and job-linked layouts.

## Redesign

[The redesign notes](./docs/redesign.md) cover the shared visual style, the Home Layout
canvas, recorded framing in 3D, and on-device nameplate scanning.

## Audit foundation (Phase 1A)

The new audit domain, conditional validation/completion, and isolated IndexedDB
repository are available as standalone modules. The separate audit application
uses them for local job creation and Job Information editing. Phase 5B adds a
versioned, job-linked map snapshot store without changing the audit field schema.
See the [Phase 1A architecture, storage contract, tests, and open decisions](./docs/phase-1a-foundation.md).

Run all map and audit tests with `npm test`, and the audit-only strict TypeScript
checks with `npm run test:audit:types`. IndexedDB tests use a development-only
`fake-indexeddb` dependency and share contract cases with native browser tests.

## HVAC zones (Phase 11)

HVAC & DHW organizes heating, cooling and distribution into automatically numbered
**Zones** shared with Home Layout. In a job's layout, the **ZONES** button at the top left of
the canvas opens zone mode to assign conditioned spaces; zones created in either place appear in the
other. Zone loads are estimated from mapped conditioned area and can be overridden.
See [Phase 11 HVAC zones](./docs/phase-11-hvac-zones.md) for the data model, workflows,
load allocation, Snugg Pro relationship and the approved map seams.

## Audit application preview (Phase 9)

The fifth workflow step, [Diagnostics & Safety](./docs/phase-9-diagnostics.md),
adds five local assessment workspaces while retaining the existing `testing` route.

Run `npm run dev`, then open **`/audit.html`** on the displayed local URL.
The root opens My Jobs; the original map stays at **`/index.html`**.
Recent Jobs and New Job now create, persist, and reopen local audit records.
Opening a job restores its last section/subsection, or opens Job by default.
Legacy dashboard URLs redirect without changing job IDs. A persistent property
header and seven-step chevron workflow replace the dashboard detour. Recent Jobs
and New Job retain their full-width workspaces. The dark application-level rail
defaults to 68px and remembers explicit expanded/collapsed preferences.
Job, Building, Envelope, and HVAC + DHW share contextual landscape navigation,
compact portrait tabs, refined controls, and a fixed Layout/workflow footer.
Major assessment editors share the near-fullscreen native dialog standard.
My Jobs, New Job, and the existing Layout/Testing/Review workspaces use the same
visual foundation. Diagnostics & Safety records observations and tests. Review
summarizes findings and uses the [completion policy architecture](docs/review-completion.md);
audits without a matching configured policy do not receive a percentage.
Review also generates a local [PDF assessment report](docs/phase-10-audit-reports.md)
with opt-in photos and all saved floorplans; no upload is performed.
Stages A/B were approved and checkpointed in `77baade`; **Stage C is uncommitted
for visual review**. Phase 9 has not started.
See [Phase 8B design contracts, scope, file inventory, and verification](./docs/phase-8b-design-system.md).
See the [Stage C rollout report and verification](./docs/phase-8b-stage-c.md)
for the application-wide changes and file inventory.
JOB now opens an editable customer/property workspace with eight compact
subsections, normal text inputs, inline Unknown choices, local autosave, validation, and reviewed
revision-conflict recovery. Successfully saved edits update the same canonical
record used by the header and Recent Jobs. Unsaved drafts remain in the current
tab only; wait for **Saved locally** before closing or reloading.
The workflow **Layout** step shows a [read-only overview of saved floorplans](./docs/phase-9b-layout-overview.md).
The persistent bottom-left **Layout** shortcut and **Open Home Layout** action open the
map in the same tab, in a separate document with a validated internal job ID. Completed edits autosave locally;
**Return To Job** flushes saves and restores the previous audit section/subsection.
Opening the original map directly still uses standalone manual JSON Save/Load.
BUILDING now provides General, Configuration, Foundation, and Systems subsections
using the same controls and autosave session as JOB. Its conditioned area reads
the current saved Home Layout measurement; an intentional manual override takes
precedence until **Use Layout Value** is selected. Occupants, bedrooms, and
bathrooms are shared with JOB, not copied. Phase 6B adds button-first entry,
a century/decade/year picker, contextual observation actions instead of
persistent state dropdowns, and calculated foundation status. Verified/suggested
layout measurements also supply height, conditioned footprint dimensions,
front direction, positive basement inclusion, garage footprint, floor-over-garage
overlap, and sufficiently classified foundation shares. Ambiguous geometry
remains review/manual entry, not an invented value.
Garage footprint and floor above garage are separate fields; compatible
record migrations preserve existing observations. Audit record schema is now
7 (mechanical additions), measurement settings schema is 3 (Envelope links),
and IndexedDB database version remains 3; old records migrate on read.
Completion remains **Not configured**; Testing and review workflows
are still placeholders. Envelope opens a compact Attics & Ceilings overview
for active jobs. Attic entrances and four insulation categories (Flat, Slope,
Knee Wall, Vault) have summary rows; selecting a row or Add opens an editing
modal. Flat, Slope, and Vault reuse saved Home Layout measurements, with
independent manual overrides and a Use Layout Value reset. Knee Wall extraction
also checks regular floors: Flat surfaces are used only when their subtype and
geometry are verified; unknown or vertical surface area needs manual coverage.
Auditors can record multiple insulation areas, layers, framing observations,
and attic entrances. Optional mapped-object checkboxes preserve geometry
references and populate coverage from the validated union of selected areas.
Used objects require an explicit reuse choice. Coverage displays entered
assembly totals without treating unanswered areas as zero; detected shared
map references require review instead of an invented allocation.
Walls, Windows & Doors, Floors, and Foundations also use modal assessment forms.
HVAC + DHW now provides repeatable Heating, Cooling, Distribution and Water Heating
subsections, linked physical equipment and map markers, separate replacement
planning, and atomic local saving. See [Phase 8 mechanical assessment](./docs/phase-8-mechanical.md).
Phase 5C provides the saved-layout measurement bridge:
authoritative conditioned area, provenance, attic Flat/Slope/Vault unions,
contained-storage deductions, and independent auditor overrides. Building is
its first active form consumer; Phase 7A's attic UI is its second. Existing jobs and
layouts are preserved, with a separate store for attic overrides and assembly
links. Measurements are derived from saved revisions on read, not cached copies
written over audit observations.
See [Phase 6B controls, calculations, assumptions, migration, and verification](./docs/phase-6b-building-refinement.md).
See [Phase 7A attic records, save and geometry boundaries](./docs/phase-7a-attics-ceilings.md).
Final Building polish adds shared display-only measurement formatting, compact
Layout notes/reset actions, and cleaner ordinary controls. Full stored precision
and calculations are unchanged. Future modules must follow the
[permanent measurement display standards](./docs/tablet-application-architecture.md#permanent-measurement-display-standards).
See [Phase 6 Building checkpoint](./docs/phase-6-building-information.md).
See [Phase 5C measurement contract, geometry rules, overrides, and unresolved cases](./docs/phase-5c-measurement-bridge.md).
See [Phase 5B storage, navigation, recovery, tests, and future measurement bridge](./docs/phase-5b-job-layout.md).
See [Phase 5 fields, autosave, recovery, and verification](./docs/phase-5-job-information.md).
See [company administration, multi-tenancy, source ownership, and migration design](./docs/company-administration-architecture.md).
External-source read-only behavior currently exists only as tested presentation
scaffolding; there is no authentication, live synchronization, Admin UI, or
secure multi-company storage in this local application.
See [Phase 4 navigation and map isolation](./docs/phase-4-navigation.md).
See [Phase 3 dashboard, job context, and verification](./docs/phase-3-dashboard.md).
See [Phase 2 behavior, storage boundaries, and tests](./docs/phase-2-jobs.md).

`npm run build` builds the original map first and the separate audit document
second, without shared output chunks. Run `npm run test:shell:build` afterward
to verify unchanged map CSS/PWA/protected source and the approved six-file
integration boundary. Map JavaScript intentionally includes the new job-mode
adapter; the original JavaScript hash is retained in the Phase 5B documentation.
`npm run preview` serves both production documents.

See [Phase 1B architecture, preview routes, and verification](./docs/phase-1b-shell.md).
All future audit UI must follow the permanent
[fixed-viewport, tablet-first application contract](./docs/tablet-application-architecture.md).

## Cape Cod ceilings

Choose **CAPE COD (VERTICAL)** or **CAPE COD (HORIZONTAL)** in a rectangle's
Ceiling Type menu. Vertical divides the footprint into left/center/right sections;
horizontal divides it into top/center/bottom sections. The center is flat at HIGH,
and the two outer sections slope evenly from HIGH at the dotted dividers to LOW
at the outside edges. HIGH must be at least LOW.

The center starts as close to 50% of the cross-section as whole-foot section
sizes allow. For example, an 18-foot span starts with 5-foot outer sections and
an 8-foot center. If fractional outer sections are unavoidable, the center
still starts at a whole-foot size. Existing saved divider positions are preserved.
All three sections remain at least 2 feet wide, requiring a minimum cross-section
of 6 feet. In focus mode, drag either divider to move both symmetrically in
1-foot increments. Arrow keys also move a focused divider. Movement is clamped
at the 2-foot limits, even when reaching a limit requires a fractional last step.
While dragging, live measurements show each outer section's edge-to-divider
distance and the center's divider-to-divider distance. Vertical ceilings show
section widths; horizontal ceilings show section heights. Measurements use
decimal feet (up to two decimal places) and disappear when the drag ends or is
canceled.
Rectangle resizing and orientation changes preserve the center proportion,
subject to those minimums. Cape Cod is available on rectangular footprints,
not polygonal bump-outs; attic floors keep their existing ceiling controls.

The full footprint counts toward area unless excluded/unconditioned. Volume is
`center area * HIGH + combined sloped area * (HIGH + LOW) / 2`.
Project calculations integrate the actual height in each footprint cell, so
overlapping rectangles retain the existing topmost-rectangle precedence.
Ceiling settings and divider proportions are saved with the rectangle and
included in JSON exports; the dotted dividers and ceiling annotations also
appear in PDF exports.

Run the ceiling geometry and project-metrics regression tests with `npm test`
(Node.js 22.18+ or 24+).

Currently, two official plugins are available:

- [@vitejs/plugin-react](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react) uses [Oxc](https://oxc.rs)
- [@vitejs/plugin-react-swc](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react-swc) uses [SWC](https://swc.rs/)

## React Compiler

The React Compiler is not enabled on this template because of its impact on dev & build performances. To add it, see [this documentation](https://react.dev/learn/react-compiler/installation).

## Expanding the Oxlint configuration

If you are developing a production application, we recommend enabling type-aware lint rules by installing `oxlint-tsgolint` and editing `.oxlintrc.json`:

```json
{
  "$schema": "./node_modules/oxlint/configuration_schema.json",
  "plugins": ["react", "typescript", "oxc"],
  "options": {
    "typeAware": true
  },
  "rules": {
    "react/rules-of-hooks": "error",
    "react/only-export-components": ["warn", { "allowConstantExport": true }]
  }
}
```

See the [Oxlint rules documentation](https://oxc.rs/docs/guide/usage/linter/rules) for the full list of rules and categories.
