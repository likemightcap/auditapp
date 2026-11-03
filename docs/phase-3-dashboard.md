# Phase 3: Job Dashboard

Historical phase guide: Phase 3 was subsequently checkpointed in `383b076`.
[Phase 4](./phase-4-navigation.md) refines navigation and replaces the Layout
placeholder with a protected map-access screen.
[Phase 5](./phase-5-job-information.md) replaces the read-only active-job
lifecycle described below with shared editable sessions, preserving drafts and
focused controls through refresh and autosave.

Phase 2 was reviewed, tested, built, and checkpointed as `ec94e01` before this
work began. Phase 3 adds job navigation and persistent identity only. Audit
fields, submission workflows, integrations, and map association are not added.

## Dashboard and job context

- Six icon cards: JOB, BUILDING, ENVELOPE, HVAC + DHW, TESTING, and LAYOUT.
- A separate prominent REVIEW AUDIT action opens the review placeholder.
- Every card, sidebar link, section pager, and Dashboard return link retains the
  encoded internal job ID. Browser Back/Forward and direct hash URLs work.
- The property address, customer, internal status, and audit date appear in a
  stationary header above the workspace. Change job returns to Recent Jobs.
  Portrait navigation does not hide this header.
- The shell owns one active repository read, shared by the header and content.
  There is no second job store or copied editable aggregate. The existing
  canonical model and IndexedDB implementation are unchanged.
- Reads revalidate on route changes, window focus, and explicit Retry. The read
  result is tagged with its source, route, and retry generation. A changed route
  gets a loading state during render, before effects run. Late responses cannot
  replace the active record. A repository result with the wrong ID is rejected.
- Loading, missing/deleted records, and read failures never retain a previous
  job's header or dashboard. Missing jobs are not recreated.
- New Job remains mounted independently, preserving Phase 2 draft/retry behavior.
- `#/jobs/preview` remains an explicitly labeled navigation-only preview; it does
  not select or load a saved job.

## Completion is deliberately neutral

Every card shows **Not configured**. No numeric percentages, progress bars, or
claims of completeness are emitted. No executable production completion profile
has been approved. Stored `review.profileId` / `profileVersion` metadata alone
does not constitute one, and Draft/Submitted status does not imply completion.

Future approved policies must use the canonical completion engine. Grouping HVAC
with DHW, and any testing/utilities aggregation, still needs an explicit approved
policy rather than averages or invented defaults. No Phase 1A completion behavior
was changed.

## Fixed-viewport layout and map isolation

The [permanent tablet contract](./tablet-application-architecture.md) continues
to apply. The six cards use three columns in landscape and two in portrait.
The workspace uses the remaining height below fixed chrome. All six cards and
Review fit at the four target tablet dimensions without scrolling. Narrow phones
and reduced-height windows may scroll the workspace internally; navigation and
job context stay in place. Exceptionally long names/addresses scroll inside a
bounded identity region rather than expanding the page or being silently cut off.

LAYOUT opens an accurate placeholder. Its existing standalone-map link opens
`./index.html` in a separate tab with `noopener noreferrer`, passing no job ID
or data. Map Save/Load remains manual and unrelated to audit jobs.
The original entry point, source, styles, gestures, storage, routing, manifest,
service worker, and production JavaScript/CSS bytes remain untouched.

## New and modified files

| Files | Change |
| --- | --- |
| [Dashboard.tsx](../src/audit-shell/Dashboard.tsx) | New six-card dashboard and separate Review action. |
| [JobContext.tsx](../src/audit-shell/jobs/JobContext.tsx) | New persistent canonical job identity and unloaded states. |
| [AuditShell.tsx](../src/audit-shell/AuditShell.tsx), [JobRecord.tsx](../src/audit-shell/jobs/JobRecord.tsx), [useAuditRead.ts](../src/audit-shell/jobs/useAuditRead.ts) | Shared active read, route invalidation, mismatch/error handling, persistent context wiring. |
| [audit-shell.css](../src/audit-shell/audit-shell.css), [jobs.css](../src/audit-shell/jobs/jobs.css) | Fixed header, balanced card grid, completion chips, bounded identity. |
| [auditDashboard.test.mjs](../tests/auditDashboard.test.mjs) | New four automated rendered-component tests using existing React/Vite tooling. |
| [auditDashboard.browser.mjs](../tests/helpers/auditDashboard.browser.mjs), [auditDashboard.fixtures.ts](../tests/helpers/auditDashboard.fixtures.ts) | New native-browser flow, viewport assertions, and synthetic fixtures. |
| [auditJobs.browser.tsx](../tests/helpers/auditJobs.browser.tsx), [auditJobs.repository.ts](../tests/helpers/auditJobs.repository.ts), [auditShell.browser.mjs](../tests/helpers/auditShell.browser.mjs) | Extend existing isolated test harness and update dashboard expectations. |
| [verifyShellBuild.mjs](../tests/verifyShellBuild.mjs) | Also reject dashboard fixture markers in production assets. |
| [README](../README.md), [Phase 2 guide](./phase-2-jobs.md), [tablet architecture](./tablet-application-architecture.md), this guide | Current preview, historical checkpoint, persistent context contract, and Phase 3 documentation. |

No dependencies or package manifests changed.

## Preview

The review server remains at **http://127.0.0.1:5191/audit.html**.
Open a Recent Jobs record, or create a new starter job, to see its dashboard.
The optional navigation-only preview is `/audit.html#/jobs/preview`.
The original map remains **http://127.0.0.1:5191/**.

## Verification

```sh
npm test
npm run test:audit:types
npm run build
npm run test:shell:build
npm run lint
```

- 73 Node tests pass, including all 12 original map tests and four new dashboard
  component tests. Audit and shell strict TypeScript checks pass.
- Both production builds pass. Protected map JavaScript/CSS hashes, original
  HTML references, and legacy PWA files match the baseline. No new lint findings;
  existing map warnings and the large-map-bundle advisory remain pre-existing.
- 112 shell page checks plus eight loaded-dashboard viewport checks pass at
  1024x768, 768x1024, 1180x820, 820x1180, 1440x900, 390x844, 600x960, and 1024x500.
  All four tablet sizes keep six cards and Review fully visible, with no document
  scrolling, clipping, or undersized touch targets.
- Native IndexedDB browser tests cover Phase 2 creation/retry/list behavior;
  selected records; every module and return route; encoded IDs; Back/Forward;
  stale reads; wrong-ID results; missing/deleted records; read retry; and absence
  of writes during navigation. A DOM observer checks header/navigation identity
  consistency during transitions.
- Reload/direct module URLs and deleted-record reloads pass. Production creation,
  module refresh, and Review navigation also pass beneath `/auditapp/`.
- Rotation, portrait navigation with visible job context, long identity text,
  and a simulated 360px visual viewport with a 42px offset pass. Physical tablet
  keyboard/browser-chrome verification is still required before field release.

Browser regression helpers run on an isolated development origin:
`/tests/fixtures/audit-jobs.html`. Import `auditDashboard.browser.mjs` there and
call `runAuditDashboardChecks()`. For synthetic screenshot data only, append
`?dashboard-fixture`. Fixtures use a separate test database and are excluded from
production; never populate the user's review origin with them.

Phase 3 was verified and checkpointed before beginning the separately approved
Phase 4 work.
