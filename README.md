# React + TypeScript + Vite

This template provides a minimal setup to get React working in Vite with HMR and some Oxlint rules.

## Audit foundation (Phase 1A)

The new audit domain, conditional validation/completion, and isolated IndexedDB
repository are available as standalone modules. They are not connected to the
mapping application. The separate audit application uses them for local job
creation and Job Information editing.
See the [Phase 1A architecture, storage contract, tests, and open decisions](./docs/phase-1a-foundation.md).

Run all map and audit tests with `npm test`, and the audit-only strict TypeScript
checks with `npm run test:audit:types`. IndexedDB tests use a development-only
`fake-indexeddb` dependency and share contract cases with native browser tests.

## Audit application preview (Phase 5)

Run `npm run dev`, then open **`/audit.html`** on the displayed local URL.
The original map stays at **`/`** (or `/index.html`).
Recent Jobs and New Job now create, persist, and reopen local audit records.
Opening a job displays six dashboard cards, a separate Review Audit action,
and a persistent property/customer header. Recent Jobs and New Job use the full
width without a sidebar. Inside a job, navigation collapses to a 68px icon rail
and remembers explicit preferences across reloads.
JOB now opens an editable customer/property workspace with eight compact
subsections, normal text inputs, inline Unknown choices, local autosave, validation, and reviewed
revision-conflict recovery. Successfully saved edits update the same canonical
record used by the header and Recent Jobs. Unsaved drafts remain in the current
tab only; wait for **Saved locally** before closing or reloading.
Layout provides protected access to the original map in a separate tab, with
manual-save and return guidance. Completion remains **Not configured**; the
other audit modules and review workflow are still placeholders.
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
to verify the original map JavaScript/CSS bytes against the Phase 1A baseline.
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
