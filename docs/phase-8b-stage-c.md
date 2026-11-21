# Phase 8B Stage C: application-wide design rollout

## Approval, checkpoint and scope

Stages A/B were reviewed against their approved scope, revalidated with 235
passing tests, strict audit/shell TypeScript checks, lint, both production
builds and protected-map verification, and committed as **`77baade`**.

Stage C implements the approved application-wide visual rollout and workflow
refinements. Its changes remain **uncommitted for review**. Phase 9 Testing has
not started. Existing Testing and Review routes are still honest placeholders.
No audit schema, field catalog, repository, calculation, ownership policy,
mechanical relationship, map engine, map CSS, PDF export or PWA file was changed.

## Connected chevron geometry

Each workflow link is one CSS polygon with a full-shape background. The notch
and arrow tip use the same shared depth, with consistent heights and a narrow
separator. First/last outer corners are rounded. There are no rotated diamond
pseudo-elements, detached arrow overlays or downward active tabs.

The enclosing transparent element provides a shape-following shadow and does
not intercept pointer events; the clipped link owns the entire clickable shape,
including its tip. Keyboard focus uses an inset gold outline plus an outer
shadow. Native checks verify equal heights, absent decorative pseudo-elements,
clickable arrow tips and visible keyboard focus.

Active blue and future configured completion green remain supported. Configured
status markers participate in link layout; unconfigured markers retain their
accessible description without tiny decorative circles. Production still
supplies no completion policy and displays no invented percentage.

## Shared contextual workspaces

The existing [SubsectionNavigation](../src/audit-shell/SubsectionNavigation.tsx)
now defaults to contextual presentation. All modules use their original IDs,
icons and selection handlers:

- Job: Customer, Property, Audit Details, Program, Utility Bills, Household,
  Concerns and Notes.
- Building: General, Configuration, Foundation and Systems.
- Envelope: Attics & Ceilings, Walls, Windows & Doors, Floors and Foundations.
- HVAC + DHW: Heating, Cooling, Distribution and Water Heating.

One `audit-contextual-workspace` grid owns the navigation, content and optional
save row. Landscape has a left card with a bounded scrollable list. The save
area uses its own grid row, not an overlay or a guessed reserved height.
Portrait uses compact wrapping tabs; keyboard-height views retain four-column
wrapping navigation. No routine dropdown or sideways tab strip was introduced.
The eight Job destinations remain usable without document-level scrolling.

Tab/panel IDs, roving tabstop, arrow/Home/End navigation, responsive
`aria-orientation`, and automatic visibility of the selected destination are
shared. Stable route handling, UI preference storage, browser history, and
Return to Job restoration remain unchanged.

Testing/Review have no implemented subsections to invent. They inherit the
shared placeholder treatment; future real subsections can use this component.

## Forms, cards and standalone screens

Shared tokens now cover Job, Building, Envelope and Mechanical form controls,
numeric units, dropdowns, preset/segmented choices, year controls, source notes,
summary cards, Add actions, conditional groups and errors. Selected presets
use blue with non-color selection cues. Checkboxes remain native inside
comfortable labeled targets. Read-only/source-managed values remain visibly
distinct and use the same ownership decisions as before.

Envelope retains coverage, insulation layers, map references, overrides and
compact record summaries. Mechanical cards retain their equipment descriptions,
capacities, locations and load allocation; the data model is unchanged.
New Job groups the existing fields under Customer and visit / Property address.
My Jobs retains its canonical record list and refresh/open behavior.
Neither standalone screen displays active-job chrome or a Layout dock.

The Layout workspace, loading, empty, missing-record, error, conflict and
existing placeholder states use the shared surfaces. Layout explanatory text
now accurately describes the existing source-aware measurements and preserved
manual overrides. It does not change measurement behavior.

## Major editing dialog standard

The existing native dialog infrastructure is preserved. Shared near-fullscreen
styles now apply to insulation, attic entrances, walls, windows/skylights/doors,
floor assemblies, foundation assessments, HVAC, distribution and water heating.
Headers carry a semantic icon/title, footers retain Save/Cancel/Delete actions,
and the form body scrolls internally. Tablet width/height are each verified
between 90% and 97% of the viewport.

[useEditingDialog](../src/audit-shell/useEditingDialog.ts) extracts the repeated
native lifecycle: open, before-unload draft protection, close and focus return.
If a saved/deleted record removes the original opener, focus returns to the
selected subsection. Native modality, Escape handling, save locks, confirmation,
validation, retry and revision-conflict behavior stay in their existing editors.
The smaller effective-area editor stays compact and shares the lifecycle.
Native small confirmations remain compact.

## Save and workflow presentation

The canonical property header is the single routine local save indicator.
Job/Building/Envelope retain explicit Save now and Retry save, with contextual
guidance for dirty/invalid/failed edits. Mechanical no longer repeats an inert
status-only bar; its real saves remain in the editors. Conflict/retry actions
are preserved. The global footer remains responsible for primary workflow
navigation. All contextual workspaces share explicitly labeled subsection
arrows, with disabled endpoints. The arrows call the same selection handler
as the tabs and never change the primary module. On portrait tablets they
appear below the form beside Save now; at keyboard height they sit beside
the tabs. The bottom-left Layout dock keeps its appearance and reserved space.

Section headers present Take Photos, Add Photos, and Add Note, in that order.
The property header also offers both photo placeholders. Neither photo action
can capture, select, upload, or claim success. Add Note still opens existing
Job Notes. Progress/requirement contracts remain as documented in the
[A/B design contracts](./phase-8b-design-system.md). Future photo associations,
CompanyCam/local-media behavior and deferred checklist scope are documented in
the [integrations architecture](./company-administration-architecture.md#deferred-photo-capture-and-evidence).
No production templates, photo capture, uploads, synchronization, custom icon
library or new diagnostic functionality was added.

## Verification

- Full automated suite: **237 passed, 0 failed**.
- Strict audit and shell TypeScript: passed.
- Lint: passed; pre-existing map warnings remain.
- Both production builds: passed; existing large-chunk advisories remain.
- Protected-map/PWA boundary verification: passed.
- Native Stage C runner: **360 viewport/subsection checks**, including all four
  tablet sizes, expanded/collapsed rails, orientation changes and short
  768/390-wide keyboard views.
- **11 editor types**: native cancel/focus return, save, reload and persisted
  record counts checked. Four tablet sizes and a short keyboard view are checked
  for every major dialog.
- Existing design-system/New Job/job-isolation, Envelope refinement, and
  Job/Layout/Building/Attic native regression runners: passed.
- Actual application screenshots: My Jobs, New Job, Job, Building, Envelope,
  HVAC + DHW, insulation modal, equipment modal and portrait Job.

Native checks retain real hit testing, >=44px controls, >=16px input text,
minimum usable content height, no horizontal content overflow, no document
scrolling, and dock/footer separation. Updated legacy assertions test every
scrollable contextual tab for reachability rather than assuming all eight
landscape rows fit simultaneously. Reload assertions wait for the same exact
persisted values, not a partially loaded document.

Commands:

```sh
npm test
npm run test:audit:types
npm run test:shell:types
npm run lint
npm run build
npm run test:shell:build
node tests/runEnvelopeRefinementBrowser.mjs
node tests/runDesignSystemBrowser.mjs
node tests/runJobLayoutBrowser.mjs
DESIGN_SCREENSHOTS=/absolute/output/path node tests/runDesignRolloutBrowser.mjs
```

Native runners use the isolated preview origin `http://127.0.0.1:5193` and a
disposable Chrome profile on debugging port 9237. Run them sequentially.
The design harness bypasses service-worker/cache reads for unversioned dev
modules; it does not modify production PWA code. The Stage C runner resets only
its named development fixture, `phase8b-rollout-prototype`, never real jobs.

Review URL:
`http://127.0.0.1:5193/audit.html#/jobs/phase8b-rollout-prototype/building`

## Known limitations

Physical iPad/Android browser chrome, virtual keyboard, safe-area and bright-light
testing remain necessary before field release. Real assessment forms contain
more fields than the simplified mockups and intentionally scroll. Long
landscape subsection lists scroll inside the contextual panel; portrait lists
wrap. Photos, templates, settings, sync, integrations and diagnostics remain
outside scope. A missing completion policy is not a completed audit.

## Stage C file inventory

New:

- [useEditingDialog.ts](../src/audit-shell/useEditingDialog.ts)
- [runDesignRolloutBrowser.mjs](../tests/runDesignRolloutBrowser.mjs)
- [designBrowser.mjs](../tests/helpers/designBrowser.mjs)
- [subsectionChecks.browser.mjs](../tests/helpers/subsectionChecks.browser.mjs)
- This report.

Modified application files:

- [DesignSystem.tsx](../src/audit-shell/DesignSystem.tsx),
  [WorkflowNavigation.tsx](../src/audit-shell/WorkflowNavigation.tsx),
  [SubsectionNavigation.tsx](../src/audit-shell/SubsectionNavigation.tsx),
  [design-system.css](../src/audit-shell/design-system.css),
  [LayoutWorkspace.tsx](../src/audit-shell/LayoutWorkspace.tsx).
- [JobInformation.tsx](../src/audit-shell/job-info/JobInformation.tsx),
  [BuildingInformation.tsx](../src/audit-shell/building/BuildingInformation.tsx),
  [SessionControls.tsx](../src/audit-shell/fields/SessionControls.tsx).
- [EnvelopeInformation.tsx](../src/audit-shell/envelope/EnvelopeInformation.tsx),
  [AtticEditorModal.tsx](../src/audit-shell/envelope/AtticEditorModal.tsx),
  [WallsSection.tsx](../src/audit-shell/envelope/WallsSection.tsx),
  [OpeningsSection.tsx](../src/audit-shell/envelope/OpeningsSection.tsx),
  [FloorsWorkspace.tsx](../src/audit-shell/envelope/FloorsWorkspace.tsx),
  [FoundationsWorkspace.tsx](../src/audit-shell/envelope/FoundationsWorkspace.tsx),
  [FloorFoundationFields.tsx](../src/audit-shell/envelope/FloorFoundationFields.tsx).
- [MechanicalInformation.tsx](../src/audit-shell/mechanical/MechanicalInformation.tsx),
  [RecentJobs.tsx](../src/audit-shell/jobs/RecentJobs.tsx),
  [NewJob.tsx](../src/audit-shell/jobs/NewJob.tsx).

Modified tests and documentation:

- [auditDesignSystem.test.mjs](../tests/auditDesignSystem.test.mjs),
  [auditDashboard.test.mjs](../tests/auditDashboard.test.mjs),
  [designSystem.fixture.ts](../tests/helpers/designSystem.fixture.ts).
- [runDesignSystemBrowser.mjs](../tests/runDesignSystemBrowser.mjs),
  [runEnvelopeRefinementBrowser.mjs](../tests/runEnvelopeRefinementBrowser.mjs),
  [runJobLayoutBrowser.mjs](../tests/runJobLayoutBrowser.mjs),
  [buildingBrowserChecks.mjs](../tests/helpers/buildingBrowserChecks.mjs),
  [atticBrowserChecks.mjs](../tests/helpers/atticBrowserChecks.mjs).
- [README](../README.md), [A/B checkpoint report](./phase-8b-design-system.md),
  [permanent tablet contract](./tablet-application-architecture.md).
