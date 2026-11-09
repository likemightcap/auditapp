# Phase 5: Job / Customer Information

Phase 4's intended changes were reviewed, all 77 tests and strict TypeScript
checks passed, both documents built, and the protected map asset checks passed.
The Phase 4 checkpoint is `c4374b5`. Baseline Phase 5 was subsequently
checkpointed in `c542ae0`. The [Phase 5 refinement and company architecture](./company-administration-architecture.md)
simplifies the field controls and adds non-persisted source/editability contracts.
The refinement is included in the Phase 5 controls checkpoint preceding Phase 5B.

## Workspace

Open a real job, then choose **JOB**. Eight subsections organize Customer,
Property, Audit Details, Program, Utility Bill Access, Household, Customer
Concerns, and optional Notes. An icon-and-label tab grid and save feedback stay
fixed around one internal scroller. All eight destinations remain visible without step arrows; module
navigation remains in the sidebar and the fixed Dashboard action.

The existing navy/blue appearance, full-width Recent/New Job screens, expanded
sidebar, 68px rail, phone navigation, and UI preference remain intact. Subsection
position and unsaved fields survive audit navigation within the same tab.
Optional note cards are collapsed; selecting Other as a concern exposes the
general notes entry point. Program Other reveals its description; changing the
program retains that description rather than erasing data.

The tab grid never scrolls horizontally: it uses four columns normally, three
at viewport widths of 560px or less, and two at 430px or less.
Arrow keys and Home/End support roving focus. The existing audit-only
visual-viewport handler keeps focused inputs visible. The earlier keyboard
results below predate the final always-grid revision. Phase 5B subsequently
retested the grid and added compact-height four-column navigation plus reduced
audit chrome to keep fields usable with a short keyboard viewport.

## Canonical mapping

No schema migration, canonical option-enumeration change, repository change,
dependency, or second persistent store is introduced. A central UI preset catalog
provides numeric entry shortcuts without limiting the stored numeric values.

| UI information | Existing canonical location |
| --- | --- |
| Primary/legal owner; secondary owner | `customer.owners[0]` and `[1]` |
| Additional non-owner contact name | Named `customer.contacts` entry, with unanswered kind/value and explicit non-primary classification |
| Primary/alternate phone and email | First contact of the matching kind with explicit `primary: true/false` |
| Street, line 2, city, state, postal code | `property` |
| Auditor, audit/results dates, type, stage | `auditMetadata` |
| Funding program and Other description | `program` |
| Bills available and retrieval method | `billAccess` |
| Years owned, occupants, bedrooms, bathrooms, HOA | `household` |
| Eighteen selectable concern choices | `concerns` |
| General, mechanical, weatherization notes | `notes` |

New Job already populates the primary owner, property, and audit date in these
same locations. Editing them does not create another customer or address.
Existing entity IDs, additional owners/contacts, billing data, unrelated
modules, integration identifiers, and untouched provenance remain unchanged.
Extra people that do not map to the editor's named slots are shown read-only,
not silently reclassified or removed. New entity IDs survive failed retries.

As clarified by the user, retrieval options retain **Contractor / Office** and
**HOA / Property Manager**. All program, job-type, audit-stage, bill, retrieval,
and concern choices come from the existing source-aware catalogs.

Customer, property/location, service-job identity, audit metadata, and program
remain conceptually separate. No ServiceTitan or Snugg Pro API, credential,
authentication flow, or invented external identifier is added. Audit stage is
not the internal job status or a submission/completion claim.

## Saving and recovery

- One transient editing session per visited job owns its committed snapshot and
  sparse raw-input edits. The header and workspace share its read result.
  Sessions are isolated by the exact internal job ID, including encoded IDs.
- Text saves after blur; selections and chips use a 350ms debounce. **Save now**
  is also available. An actively edited text field is excluded from other
  pending saves, and no save response replaces newer keystrokes or raw input.
- Writes are serialized. A returned transaction acknowledges only the field
  generations it actually saved. Newer changes remain pending and save next.
- All writes go through the existing transactional IndexedDB `save` method,
  using the aggregate's revision and creation identity. Success feedback means
  the transaction committed, not merely that a write was requested.
- Successful saves update the persistent property/customer header and refresh
  Recent Jobs, including saves that finish after navigation.
- Storage failures keep edits in memory and offer Retry. Errors in a job that
  is not currently being edited leave a visible return-to-unsaved-job notice.
  Deleted records are never automatically recreated.
- Revision conflicts stop automatic writes. **Review latest version** shows
  the latest and local values of every changed field. Only **Apply my edits to
  reviewed version** applies those changed fields to that snapshot. Unrelated
  latest data is preserved; a second concurrent update causes another conflict.
  Failed review reads remain explicit and recoverable without dropping edits.
- Focus/route refreshes validate identity and reject stale completions. They do
  not remount a loaded editor or discard its draft. Read failures keep an
  explicit notice alongside a previously loaded draft.

**Draft durability boundary:** unsaved edits live only in the current tab.
Navigation within the audit application retains them, but closing/reloading,
browser crashes, or device shutdown can lose them. A best-effort before-unload
warning covers dirty/in-flight sessions; browsers may suppress such warnings.
Wait for **Saved locally** before leaving the document. Saved records remain
browser-profile/origin-specific, with no cloud backup or new offline guarantee.

## Validation and completion

The editor preserves Unanswered, Unknown, Not observed, Not applicable, zero,
false, and answered-empty concern selections as distinct states. Reason text
can accompany explicit observation states. Ordinary inputs now derive states
automatically, without a separate state dropdown. Household, bills and concerns
offer inline Unknown choices instead of advanced observation menus; existing special states on ordinary
fields remain visible and preserved until deliberately replaced or reset.
**No concerns** writes an answered
empty array; **Unknown** bill availability is a field state, not a new catalog
code. Clearing normal text saves an unanswered observation; blank input on an
existing explicit special state retains that observation and its reason.

Calendar dates use native date/calendar controls with ISO date-only
(`YYYY-MM-DD`) storage and no timezone conversion. Clearing saves unanswered.
An incomplete native date is explicitly blocked from saving; it cannot erase
the previous saved date. Browser-internal partial segment text survives while
the control remains mounted, not a subsection switch; the validation issue
remains until the date is completed or cleared.
Email validation is deliberately lightweight. Phones use telephone keyboard
and autocomplete hints, preserve the raw string and show a conservative
formatted preview without rewriting the input/cursor. International numbers
and extensions remain supported. Existing applicable Job validation enforces
nonnegative numbers, whole occupants/bedrooms, and half-bath increments.
Unrelated modules' validation does not block Job saves.

Validation runs at save boundaries, not each keystroke. Invalid drafts remain
editable; a summary links to affected subsections. Explicit unknown states do
not force auditors to invent answers. No program-specific required fields or
completion policy is inferred. JOB and all other dashboard cards remain
**Not configured**, without invented percentages.

## Final Phase 5 entry refinement

- Occupants offer 1-6; bedrooms offer 0-6; bathrooms offer 1, 1.5, 2, 2.5,
  3, 3.5 and 4. Each also offers **Other / Exact**, with conditional focused
  entry. No value is selected by default. Existing numbers outside the presets
  remain exact numeric answers, including zero where allowed.
- Exact-entry mode survives navigation in the current tab without schema
  changes. Preset selection replaces the effective answer rather than retaining
  a hidden competing value. Clearing saves unanswered. Saved exact values are
  recognized on reload; UI-only selection mode is not persisted.
- Whole occupants/bedrooms use the numeric keyboard hint; bathrooms and years
  owned use decimal. No native number spinner or numeric coercion while typing.
- HOA and Bills Available use segmented choices, including explicit Unknown.
  Re-selecting the active choice clears it. Longer job/program/retrieval
  catalogs remain selects; concerns remain chips and notes remain secondary.
- Source-managed values retain the same neutral read-only presentation, with
  no editable picker, segmented answer or exact-entry override.
- Shared [permanent field-entry standards](./tablet-application-architecture.md#permanent-subsection-navigation-and-field-entry-standards)
  apply to future modules without authorizing their implementation.

New reusable files:
[SubsectionNavigation.tsx](../src/audit-shell/SubsectionNavigation.tsx),
[subsection-navigation.css](../src/audit-shell/subsection-navigation.css),
[InputControls.tsx](../src/audit-shell/fields/InputControls.tsx),
[field-controls.css](../src/audit-shell/fields/field-controls.css),
[inputPresets.ts](../src/domain/options/inputPresets.ts), and
[auditFieldControls.test.mjs](../tests/auditFieldControls.test.mjs).
Updated for this final refinement:
- [Icon.tsx](../src/audit-shell/Icon.tsx): audit-only subsection glyphs.
- [AuditFieldInput.tsx](../src/audit-shell/fields/AuditFieldInput.tsx) and
  [fieldInput.ts](../src/audit-shell/fields/fieldInput.ts): shared control selection,
  input transitions, date errors and non-destructive formatting.
- [fields.ts](../src/audit-shell/job-info/fields.ts),
  [JobSession.ts](../src/audit-shell/job-info/JobSession.ts), and
  [useJobSession.ts](../src/audit-shell/job-info/useJobSession.ts): field-specific
  keyboard/preset metadata and transient custom-entry mode.
- [JobInformation.tsx](../src/audit-shell/job-info/JobInformation.tsx) and
  [job-information.css](../src/audit-shell/job-info/job-information.css): tabs,
  accessible panel relationships and control wiring.
- [useAuditViewport.ts](../src/audit-shell/useAuditViewport.ts): bounded focus
  padding so a small keyboard-height panel does not clip the focused input.
- [auditJobInformation.browser.mjs](../tests/helpers/auditJobInformation.browser.mjs):
  tab/preset/segmented workflows, focus events and viewport checks.
- This guide and the
  [permanent tablet guide](./tablet-application-architecture.md).

Previously uncommitted source-ownership/company-architecture work is preserved.
No map files, canonical schema/repository, dependencies or future forms were changed.

## Files

| Status | Files |
| --- | --- |
| Added | [fields.ts](../src/audit-shell/job-info/fields.ts): typed bindings, catalog reuse, sparse canonical updates, validation |
| Added | [JobSession.ts](../src/audit-shell/job-info/JobSession.ts): serialized writes, retained generations, conflict recovery |
| Added | [useJobSession.ts](../src/audit-shell/job-info/useJobSession.ts): shared sessions, refresh, lifecycle warning |
| Added | [JobInformation.tsx](../src/audit-shell/job-info/JobInformation.tsx), [job-information.css](../src/audit-shell/job-info/job-information.css): editor and responsive layout |
| Modified | [AuditShell.tsx](../src/audit-shell/AuditShell.tsx): real JOB route, shared session/header, list refresh, unsaved-job notice |
| Added | [auditJobInformation.test.mjs](../tests/auditJobInformation.test.mjs), [auditJobInformation.browser.mjs](../tests/helpers/auditJobInformation.browser.mjs): mapping, lifecycle, native persistence and viewport checks |
| Modified | [auditJobs.repository.ts](../tests/helpers/auditJobs.repository.ts): isolated held/failed-save controls |
| Added/modified | This guide, [README](../README.md), historical [Phase 3](./phase-3-dashboard.md) and [Phase 4](./phase-4-navigation.md) guides |

## Preview and verification

Review application: **http://127.0.0.1:5191/audit.html**.
Open or create a job, then choose **JOB**. A real direct route is
`/audit.html#/jobs/<encoded-internal-job-id>/job`; preview IDs intentionally
remain non-editable placeholders.

```sh
npm test
npm run test:audit:types
npm run build
npm run test:shell:build
```

The final suite has **117 passing tests**: 95 baseline Phase 5 tests, 12
source/field-refinement tests and 10 new control/navigation tests. All 12
protected map tests pass. Strict
TypeScript, both production builds, exact map asset/PWA checks, and focused
lint pass. The pre-existing map bundle-size warning remains.
Native Chrome verification covers
prepopulation, real writes, reload, header/list updates, typing during a held
write, invalid inputs, explicit states, conditional values, job isolation,
storage recovery, revision conflicts, and existing creation/dashboard/history
regressions.
During baseline Phase 5, the built production application was also exercised through creation, autosave,
reload, and Recent Jobs. Opening the original map produced a separate, mounted
map with a null opener; the audit record remained byte-for-byte unchanged, and
returning selected the correct dashboard.

Final-refinement layout checks cover all eight Job subsections in both tablet
sidebar states at 1024x768, 768x1024, 1180x820, and 820x1180. Additional sizes
are 1440x900, 390x844 and 1024x500. The matrix verifies **104 editor layouts**,
**32 managed-field layouts**, **84 existing shell pages**, and navigation at
all four tablets plus desktop/phone. Native input checks also verify incomplete
date rejection, date clearing/reload, phone cursor stability, exact-number
clearing and keeping exact entry mounted when a typed value matches a preset.
Keyboard simulation checks a 360px visual viewport with a 42px offset at all
four tablets and phone width, including exact focused-field visibility.
Physical iPad/Android keyboard and browser-chrome testing remains necessary
before field deployment.

For isolated browser checks, use a separate development origin and
`/tests/fixtures/audit-jobs.html?dashboard-fixture`. Import the Job Information
browser helper and call `runJobInformationChecks()`, `checkJobInformationViewport()`,
`runJobEntryControlChecks()`, or `runJobKeyboardCheck()`. Flow suites expect fresh
synthetic fixtures. For a quiet full CLI run alongside development servers, use
`node --test --test-concurrency=1 tests/*.test.mjs`; parallel middleware test
servers may otherwise emit non-fatal development WebSocket-port warnings.
Never seed fixtures into the review origin.

The original map remains a separate document with unchanged source, styles,
entry point, PWA files, manual JSON persistence, and exact production JS/CSS.
No map linkage, map calculation, audit modules beyond JOB, integrations,
submission workflow, or Phase 6 work is included.
