# Phase 2: Recent Jobs and New Job

This guide records Phase 2, checkpointed in `ec94e01` after tests, strict types,
and protected production builds passed. The subsequent
[Phase 3 dashboard](./phase-3-dashboard.md) replaces its dashboard preview and
moves the loaded job identity into a persistent shell header.

Phase 1B, including its fixed-viewport refinement and permanent design contract,
was reviewed and checkpointed in `a02cfb3` before this work began.
Phase 2 is limited to creating, listing, persisting, and opening local jobs.
Dashboard modules remain the Phase 1B placeholders. Phase 3 completion indicators,
full customer/audit forms, integrations, submissions, and map association are not
implemented.

## Permanent layout contract

All modules must follow the [tablet application architecture](./tablet-application-architecture.md).
The document, header, page heading, and primary controls do not scroll.
Recent Jobs owns a single internal list scroller beneath its toolbar. New Job
owns a single form-body scroller above fixed Cancel/Create actions. Neither nests
inside a second scrolling workspace. Portrait navigation replaces the content
panel temporarily; it never pushes the page below the viewport.

Normal viewport changes use CSS `100dvh` directly so orientation changes do not
wait for a JavaScript height update. Reduced visual viewports (such as an
on-screen keyboard) use the audit-only viewport hook, preserving focused fields
inside their form panel. Inputs remain 16px; primary touch targets remain at
least 44 x 44 CSS pixels.

## Approved starter form

The user explicitly approved:

- Required: customer name and street address.
- Optional: address line 2, city, state, ZIP/postal code, audit date.
- Leave all other observations unanswered.

The form trims surrounding whitespace, checks actual calendar dates, retains
leading zeros in postal codes, and assigns manual provenance. Optional blanks
are `unanswered`, not unknown, zero, false, or answered empty strings. No state,
equipment, date, auditor, program, or completion defaults are invented.
Creation uses the canonical factory and full runtime decoder without changing
the Phase 1A model, catalogs, migrations, or repository.

## Persistence and draft lifecycle

- Create Job explicitly calls the existing transactional IndexedDB `create`.
  Success/navigation occurs only after commit. The stored revision is 1 and
  status is Draft.
- Save failure retains every input and exposes an actionable error. Retrying
  reuses the candidate job/owner IDs and creation timestamp; duplicate submits
  are guarded while the operation is pending. Existing records are never
  overwritten by creation.
- Unsaved form details stay in memory across audit navigation within the same
  document. They are **not** autosaved or crash-recoverable. Cancel confirms
  discard. A browser unload warning is requested for dirty/pending forms, but
  browser/mobile lifecycle rules can suppress it; wait for saved confirmation.
- Save completion does not redirect the user if they have navigated elsewhere.
  The footer reports saving/failure/success, and Recent Jobs refreshes after a
  create. Re-entering New Job exposes retained failed entries.
- Recent Jobs lists real stored records, most recently modified first. Opening a
  record does not change its revision or modification timestamp.
- List/open reads refresh on window focus and offer explicit Retry after errors.
  Pending reads are cancelled at the UI boundary when their view unmounts.
  A missing record is shown as missing, never silently recreated.
- Empty, loading, unreadable/corrupt, unavailable, and missing-record states are
  distinct. Unsupported data is not reset or hidden behind an empty state.
- Data remains local to this browser profile and **origin** (scheme, host, port).
  `localhost`, `127.0.0.1`, different ports, and deployed sites have separate
  stores. Clearing browser site data can remove saved jobs. No cloud backup,
  export, or new offline/PWA behavior is promised in this phase.

## Truthful job summaries

Recent Jobs shows address, customer, audit date, internal status, last modified,
completion availability, and submission status. It uses the canonical internal
status catalog, not external system states.

Completion is **Not configured**, not a fabricated percentage: a production
completion profile is still unapproved. Submission is **Not submitted**, or
**Marked submitted** for an existing record with that internal status; neither
claims confirmation from an external service. No sync indicator is fabricated.
Optional audit dates preserve calendar dates without timezone conversion; last
modified is displayed in the browser's local date/time format.

Opening a job shows a small read-only identity/date/status summary above the
existing placeholder navigation. It does not implement Phase 3 dashboard
calculations or a full persistent job header.

## Implementation

- `src/audit-shell/jobs/jobDetails.ts`: starter validation/mapping, read-only
  summaries, and explicit storage-error messages.
- `RecentJobs.tsx`: repository-backed list, empty/loading/error states, refresh.
- `NewJob.tsx`: retained starter form, validation, commit/error flow, fixed actions.
- `JobRecord.tsx`: read-only open boundary with missing/error handling.
- `useAuditRead.ts`: request lifecycle, race cancellation, retry/focus refresh.
- `StorageNotice.tsx`: shared load-error presentation.
- `jobs.css`: fixed-panel job UI styling.
- Audit entry and shell: repository injection and job-screen wiring.
- Audit viewport hook/CSS: normal-resize stability and compact card refinements.

The production repository is owned by the audit entry, not a StrictMode effect
that would close it during development's setup/cleanup replay. Non-persisted
pagehide closes it; a back-forward-cached document keeps its connection lifecycle.
No new dependencies were introduced.

## Preview and verification

The review server is `http://127.0.0.1:5191`:

- Audit: `/audit.html`
- New Job: `/audit.html#/new`
- Original map: `/` or `/index.html`

Start it if necessary:

```sh
npm run dev -- --host 127.0.0.1 --port 5191 --strictPort
```

Checks:

```sh
npm test
npm run test:audit:types
npm run build
npm run test:shell:build
npm run lint
```

The eight additional Node cases cover requiredness/calendar dates, canonical
mapping, unanswered values, provenance, stable IDs, postal/date formatting,
storage errors, create/reopen/isolation, sorting, and failure/retry semantics.
The full suite totals 69 tests, including all 12 protected map tests.

### Isolated browser regression tests

Use a separate temporary Vite origin, such as port 5193, and open
`/tests/fixtures/audit-jobs.html`. This test-only document uses
`audit-app-audit-records-test-phase2-browser`, never the production audit store.
It is not included in the production build. The repository test adapter can
delay/fail reads and creates; none of these controls exists in production UI.

In that test page's console:

```js
const flow = await import('/tests/helpers/auditJobsFlow.browser.mjs')
await flow.runAuditJobsFlow()
```

This verifies the empty state, required fields, failed save retention,
transaction-pending UI, duplicate submission guard, stable retry IDs, A/B
isolation, retained unsaved navigation, read failures/retry, missing records, and
a 26-record internally scrolling list. It requires an initially empty test DB.
Reload an opened fixture job to verify durable native IndexedDB recovery.

The reusable layout checks are:

```js
const layout = await import('/tests/helpers/auditShell.browser.mjs')
await layout.runAuditShellChecks()
layout.checkAuditViewport()
```

Run at 1024 x 768, 768 x 1024, 1180 x 820, 820 x 1180, desktop 1440 x 900,
phones 375 x 812 and 320 x 568, and a reduced 768 x 360 viewport. Also test a
reduced `visualViewport` without shrinking the layout viewport: focused fields
and fixed actions must stay visible, values must survive rotation, and page
offsets must stay zero. Physical iPad/Android keyboard/chrome testing remains a
field-release requirement; desktop emulation is not device certification.

Cleanup only the isolated test DB when finished:

```js
const { cleanup } = await import('/tests/helpers/auditJobs.repository.ts')
await cleanup()
```

Then leave the test document and stop its temporary server. Never clear the
production audit or map storage as test cleanup.

## Protected boundaries

### Verification results

- All 69 Node tests, strict domain/shell TypeScript checks, and both production
  builds pass. New-code lint is clean; the 27 existing map warnings remain.
- 112 shell page checks pass across the eight listed viewport sizes. Stored-job
  dashboards also fit without content scrolling at all four primary tablet sizes.
- Native IndexedDB create/retry/open/reload and the 26-record list were exercised
  through the isolated browser harness. Stale asynchronous reads cannot replace a
  newly opened job. Cancel confirmation both preserves and discards as requested.
- A 360px visual viewport with a 42px top offset was simulated independently of
  the layout viewport. Focused inputs and fixed actions stayed visible; the form
  panel scrolled internally and document offsets stayed zero. Rotation retained
  inputs. Physical-device verification remains explicitly outstanding.
- The production build was exercised under `/auditapp/`: create, open, full
  reload, and Recent Jobs listing succeeded without runtime errors. The map entry
  stayed accessible. Test-only records were removed; review-origin data was not
  populated with fixtures.
- Exact original map JavaScript/CSS hashes and protected source comparisons pass.
  The Phase 1A model/repository and dependency lockfile are unchanged.

### Isolation

The original map's source, entry, layout, styles, state, gestures, persistence,
PWA files, and routes are untouched. The original JavaScript/CSS hashes remain
pinned by the build-preservation check. The audit build now legitimately includes
the canonical repository, but it still contains no map persistence key or
service-worker registration. Existing same-origin service-worker scope remains
an unchanged, separately gated architectural limitation.
