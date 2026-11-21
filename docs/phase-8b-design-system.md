# Phase 8B: design system and Building prototype

## Scope and checkpoint

This document records the Stages A/B checkpoint. The outstanding Phase 8
mechanical implementation was validated and checkpointed as `c2d9d41` before
this work. The approved Stages A/B were subsequently checkpointed in `77baade`.
The now-authorized application-wide rollout is documented separately in the
[Stage C report](./phase-8b-stage-c.md); its changes remain uncommitted for review.
Diagnostics, submission, live integrations, template management and map editor
redesign remain outside scope. Descriptions below reflect the A/B checkpoint.

All five supplied references informed this implementation, with the Building
landscape composition as the shell reference. No device chrome, stock property
photos, external fonts, image backgrounds, framework, or new package was added.
The prototype uses actual React controls and saved records.

## Shared visual foundation

[design-system.css](../src/audit-shell/design-system.css) owns audit-only navy,
royal blue, cool surfaces, amber and green tokens, gradients, shadows, radii,
spacing and heading weight. Local system fonts remain available offline.
Shared buttons have at least 44px hit targets. Focus outlines, disabled/read-only
states, field errors and reduced-motion behavior remain explicit.

[DesignSystem](../src/audit-shell/DesignSystem.tsx) supplies progress, completion
markers, requirement markers, photo actions and modal headings. The existing
[Icon registry](../src/audit-shell/Icon.tsx) remains the sole semantic SVG
boundary. Future custom artwork replaces registry entries, not every caller;
icons inherit color and are decorative beside accessible text. No custom icon
family or third-party icon library was generated.

## Navigation and persistence

- Active jobs have a navy **application-level** rail: Active Job, My Jobs,
  local storage information and unavailable Settings. There is no sync success
  indicator. The existing versioned sidebar key still stores explicit choices;
  the default is collapsed at all active-job tablet widths.
- The seven-step workflow is always available, not a mandatory sequence. Its
  Previous/Next controls use the same stable section routes, with explicit
  boundaries. Testing and Review remain clearly described placeholders.
- Bare legacy job/dashboard links replace themselves with the remembered
  section, or Job. The parser retains its legacy route contract for bookmarks,
  the existing map adapter and browser history. The old Dashboard component is
  retained for compatibility/reference, but is not a rendered navigation stop.
- A separate versioned **UI preference**, keyed by opaque job ID, remembers
  section and Job/Building/Envelope/Mechanical subsection IDs. It contains no
  observations, identities, audit revisions or template assignments. Preference
  failures are logged and surfaced; audit records do not migrate.
- Internal navigation blurs the field and flushes pending Job/Building and
  Envelope/Mechanical sessions before leaving. Failed saves retain the route
  and draft for correction/retry. Browser history retains the existing
  session-level draft protection.
- The canonical saved job feeds street address, location, status, date and real
  auditor text. The property image is an explicit empty placeholder. A loaded
  record is not labeled freshly saved; **Saved locally** follows successful
  persistence, never just a button click.
- **Add Note** opens the existing Job Notes subsection, not a new section-note
  store. General, mechanical and weatherization notes stay in their existing
  canonical fields. The action tooltip identifies this destination. New
  section/record associations require a future stable job/entity/field scope;
  no disconnected notes are introduced.

## Stationary Layout and responsive layout

The large blue/amber Layout dock reserves space at the lower left. The workflow
footer starts beyond the dock, including when the rail is expanded or hidden.
Both Layout access points call the *same* existing guarded map integration:
flush all drafts, recheck the job, store the validated Return to Job context,
and open the same job-specific map document. The drawing editor, storage,
geometry, gestures and exports are unchanged. Job/Building return context and
scroll restoration remain intact; remembered Envelope/Mechanical preferences
also restore their exact previous subsections.

The document never scrolls. The property header, workflow, module heading,
Layout dock and footer stay stationary. Building has its own content scroller.
At landscape widths the contextual card sits to the left; its save/retry and
subsection stepping controls stay at its bottom. On shorter landscape screens,
the subsection list can scroll above those controls without covering them.
Portrait uses four visible compact tabs and a separate save row. Expanded
rail layouts adapt to the **remaining workspace width**, not orientation alone.

Phones use a temporary application menu with the job identity still present.
At keyboard heights, secondary chrome disappears, all subsection destinations
remain available, and Save now moves to the top bar. The existing visual
viewport hook also keeps focused fields inside the modal scroller. No field
or interactive control is shrunk to fit.

## Building and modal prototype

All General, Configuration, Foundation and Systems observations remain wired
through the existing controls and `JobSession`. Layout source notes, overrides,
exact numeric entry, presets, year picker, calculated foundation status,
ownership restrictions and shared household values are preserved. Numeric units
sit alongside applicable inputs and are included in accessible descriptions.
Longer real forms scroll; the simplified mockup's omitted fields were not removed.

The representative HVAC equipment editor applies the reusable
`audit-design-modal` class to the existing native dialog:

- Approximately 96% width and 94% available height at tablet sizes.
- Rounded container, backdrop, icon/title/subtitle and a clear close control.
- Fixed header/footer and a two-column internally scrolling field area.
- Separate Delete, Cancel and Save; selected options use blue plus checkmarks.
- Native modality/focus trap; explicit focus restoration after unmount.
- Escape cancels as before, except during saving; backdrop does not discard.
- Failed saves and conflicts keep the draft open. Layout stays inert behind
  the native dialog and its handler also rejects invocation while a dialog is open.

Other detailed editors retain their current layout pending Stage C. Their shared
buttons may inherit the design tokens; this is not a full module rollout.

## Progress and future templates

[progress.ts](../src/audit-shell/progress.ts) is a **presentation adapter**, not
a second completion engine. It consumes the result of the existing Phase 1A
`evaluateCompletion` policy engine. Production currently supplies `null`:
all indicators honestly say **Progress not configured**, with no percentage,
estimated time, default profile or invented audit requirement.

The contract contains a nullable profile ID/version, an overall presentation,
and presentations keyed by stable workflow section IDs. It preserves a null
percentage when applicability is unresolved. HVAC + DHW combines the engine's
required/satisfied counts, never averages its two percentages. Job also combines
the job and utilities results because Utility Bills is part of its workspace. Overall progress
comes straight from the engine, including utilities and validation issues.
Review remains unconfigured until it has an actual policy.

Completion markers support not configured, incomplete, complete, attention and
not applicable. Requirement markers separately support optional, required
unanswered, required satisfied, not applicable and not configured. Shared fields
accept an optional `requirement` presentation; subsection definitions accept
completion state. These components can be reused for conditional options and
repeatable records without assigning fictional requirements today. Text and
accessible labels accompany color. Measurement discrepancies are informational,
not automatically missing requirements.

Future template selection must resolve a company-scoped stable template/job-type
ID to an immutable published version and pin that version to the job. An approved
adapter will evaluate that version's canonical field IDs, conditional
applicability, repeatable-record and evidence requirements with the existing
policy architecture, then pass the result here. Existing jobs must not inherit
new requirements merely because an administrator publishes another version.
Company membership, management permissions, publication, assignment migration
and production template selection remain the documented future architecture,
not client-authorized capabilities implemented in this phase.

## Photos and CompanyCam

Job and module photo actions are reusable, disabled and explicitly marked
**Coming later**. Smaller layouts retain the job action where space allows;
neither capture nor upload success is fabricated. No photo bytes are added to
audit JSON, localStorage, or unrestricted base64 fields.

Future attachment metadata must identify the job and optional canonical
section/entity/observation, with a provider-independent attachment ID. Existing
distribution evidence `attachmentReference` fields must reference that contract
rather than a second evidence store. Local binary blobs belong in a separate,
bounded media store. A durable offline queue must retain unsynchronized local
images until confirmed remote storage, with explicit quota, retry, conflict and
retention policies. Configured CompanyCam projects/photos should be retained as
scoped external references without unnecessary permanent duplicate local blobs.
Provider credentials, uploads and project association are future backend work.

## Verification and review

Final Stage A/B verification:

- Full automated suite: **235 passed, 0 failed**.
- Audit and shell strict TypeScript checks: passed.
- Lint: passed with existing map warnings.
- Both production builds and protected-map/PWA boundary verification: passed.
- Native design-system, Envelope refinement, and Job/Layout/Building/Attic
  browser runners: all passed.
- Seven actual review screenshots captured: Building at 1180x820, 1024x768,
  820x1180 and 768x1024, Building with the expanded rail, and the HVAC equipment
  modal in landscape and portrait.

Phase 8 was checkpointed in `c2d9d41` before implementation. Stages A/B were
reviewed, revalidated and committed as `77baade` before beginning Stage C.

Commands:

```sh
npm test
npm run test:audit:types
npm run test:shell:types
npm run lint
npm run build
npm run test:shell:build
node tests/runJobLayoutBrowser.mjs
node tests/runEnvelopeRefinementBrowser.mjs
DESIGN_SCREENSHOTS=/absolute/output/path node tests/runDesignSystemBrowser.mjs
```

Native scripts use the existing isolated Vite origin on port 5193 and disposable
Chrome debugging on port 9237, not real audit data. The design script uses a
clearly development-only saved job and optional screenshot output. The fixture
does not install a completion profile or a fictional property photo.

Automated tests cover progress states and invalid percentages, canonical policy
aggregation, stable encoded routes, preference validation/isolation, and existing
form/domain/repository behavior. Native checks cover the four required tablets,
1100x700, desktop/phone, short 360px keyboard heights, both rail states, internal
scrolling and hit testing, modal size thresholds, focus restoration/modality,
retained failed modal saves, blocked workflow navigation on failed field saves,
retry, remembered locations, canonical notes, New Job and job isolation.
The existing map/Building/Attic native runner additionally exercises Return to
Job, pending saves, read failures, revision conflicts, source ownership,
measurement overrides and protected standalone-map behavior.

Physical iPad/Android keyboard, safe-area, browser-chrome and bright-light testing
remain necessary before field release. Production builds retain their existing
large-chunk advisory; lint retains pre-existing map warnings. No protected map
source, CSS or PWA changes are part of Phase 8B.

### File inventory

New:

- Shared UI: [DesignSystem.tsx](../src/audit-shell/DesignSystem.tsx),
  [WorkflowNavigation.tsx](../src/audit-shell/WorkflowNavigation.tsx),
  [design-system.css](../src/audit-shell/design-system.css),
  [progress.ts](../src/audit-shell/progress.ts).
- UI location: [workspacePreference.ts](../src/audit-shell/workspacePreference.ts),
  [useSubsectionPreference.ts](../src/audit-shell/useSubsectionPreference.ts).
- Verification: [auditDesignSystem.test.mjs](../tests/auditDesignSystem.test.mjs),
  [designSystem.fixture.ts](../tests/helpers/designSystem.fixture.ts),
  [runDesignSystemBrowser.mjs](../tests/runDesignSystemBrowser.mjs).
- This document.

Modified:

- [AuditShell.tsx](../src/audit-shell/AuditShell.tsx),
  [JobContext.tsx](../src/audit-shell/jobs/JobContext.tsx),
  [Icon.tsx](../src/audit-shell/Icon.tsx),
  [SubsectionNavigation.tsx](../src/audit-shell/SubsectionNavigation.tsx),
  [useSidebarPreference.ts](../src/audit-shell/useSidebarPreference.ts),
  [useAuditViewport.ts](../src/audit-shell/useAuditViewport.ts).
- [BuildingInformation.tsx](../src/audit-shell/building/BuildingInformation.tsx),
  [AuditFieldInput.tsx](../src/audit-shell/fields/AuditFieldInput.tsx).
- [EnvelopeInformation.tsx](../src/audit-shell/envelope/EnvelopeInformation.tsx)
  (subsection persistence only),
  [MechanicalInformation.tsx](../src/audit-shell/mechanical/MechanicalInformation.tsx)
  (modal prototype, focus return, display formatting and subsection persistence).
- [auditDashboard.test.mjs](../tests/auditDashboard.test.mjs),
  [auditJobsFlow.browser.mjs](../tests/helpers/auditJobsFlow.browser.mjs),
  [buildingBrowserChecks.mjs](../tests/helpers/buildingBrowserChecks.mjs),
  [building.browser.ts](../tests/helpers/building.browser.ts),
  [attic.browser.ts](../tests/helpers/attic.browser.ts),
  [runEnvelopeRefinementBrowser.mjs](../tests/runEnvelopeRefinementBrowser.mjs),
  [runJobLayoutBrowser.mjs](../tests/runJobLayoutBrowser.mjs):
  intentional route/selector changes, new preference isolation and preserved
  native assertions.
- [tsconfig.audit-shell.json](../tsconfig.audit-shell.json),
  [README](../README.md), and the
  [permanent tablet contract](./tablet-application-architecture.md).
