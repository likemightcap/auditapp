# Phase 5: Job / Customer Information

Phase 4's intended changes were reviewed, all 77 tests and strict TypeScript
checks passed, both documents built, and the protected map asset checks passed.
The Phase 4 checkpoint is `c4374b5`. Phase 5 remains uncommitted for review.

## Workspace

Open a real job, then choose **JOB**. Eight subsections organize Customer,
Property, Audit Details, Program, Utility Bill Access, Household, Customer
Concerns, and optional Notes. The subsection selector and save feedback stay
fixed around one internal scroller. Previous/Next changes subsections; module
navigation remains in the sidebar and the fixed Dashboard action.

The existing navy/blue appearance, full-width Recent/New Job screens, expanded
sidebar, 68px rail, phone navigation, and UI preference remain intact. Subsection
position and unsaved fields survive audit navigation within the same tab.
Optional note cards are collapsed; selecting Other as a concern exposes the
general notes entry point. Program Other reveals its description; changing the
program retains that description rather than erasing data.

Under compact visual-viewport heights, the redundant Previous/Next buttons
hide, but every subsection remains available through the selector. Smaller
spacing preserves a usable field scroller and the fixed Save action. The
existing audit-only visual-viewport handler keeps focused inputs visible.

## Canonical mapping

No schema migration, catalog change, repository change, dependency, or second
persistent store is introduced.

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
can accompany explicit observation states. **No concerns** writes an answered
empty array; **Unknown** bill availability is a field state, not a new catalog
code. Clearing/blanking text saves an unanswered observation.

Calendar dates use editable ISO text (`YYYY-MM-DD`) so partially entered or
invalid dates are retained for correction instead of being silently cleared by
a native date control. Canonical parsing validates actual calendar dates.
Email validation is deliberately lightweight; phones allow international
formatting and extensions. Existing applicable Job validation enforces
nonnegative numbers, whole occupants/bedrooms, and half-bath increments.
Unrelated modules' validation does not block Job saves.

Validation runs at save boundaries, not each keystroke. Invalid drafts remain
editable; a summary links to affected subsections. Explicit unknown states do
not force auditors to invent answers. No program-specific required fields or
completion policy is inferred. JOB and all other dashboard cards remain
**Not configured**, without invented percentages.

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

The suite includes 18 new Job Information unit tests plus all 77 existing
tests, including the 12 protected map tests: **95 passing tests**. Strict
TypeScript, both production builds, exact map asset/PWA checks, and focused
lint pass. The pre-existing map bundle-size warning remains.
Native Chrome verification covers
prepopulation, real writes, reload, header/list updates, typing during a held
write, invalid inputs, explicit states, conditional values, job isolation,
storage recovery, revision conflicts, and existing creation/dashboard/history
regressions.
The built production application was also exercised through creation, autosave,
reload, and Recent Jobs. Opening the original map produced a separate, mounted
map with a null opener; the audit record remained byte-for-byte unchanged, and
returning selected the correct dashboard.

Layout checks cover all eight Job subsections in both tablet sidebar states
at 1024x768, 768x1024, 1180x820, and 820x1180. Additional sizes are 1440x900,
1920x1080, 390x844, 600x960, and 1024x500. The matrix verifies 128 editor
subsection layouts, 126 existing shell pages, and navigation at every size.
Keyboard simulation checks a 360px visual viewport with a 42px offset at all
four tablets and phone width, including exact focused-field visibility.
Physical iPad/Android keyboard and browser-chrome testing remains necessary
before field deployment.

For isolated browser checks, use a separate development origin and
`/tests/fixtures/audit-jobs.html?dashboard-fixture`. Import the Job Information
browser helper and call `runJobInformationChecks()`, `checkJobInformationViewport()`,
or `runJobKeyboardCheck()`. The flow suite expects fresh synthetic fixtures.
Never seed fixtures into the review origin.

The original map remains a separate document with unchanged source, styles,
entry point, PWA files, manual JSON persistence, and exact production JS/CSS.
No map linkage, map calculation, audit modules beyond JOB, integrations,
submission workflow, or Phase 6 work is included.
