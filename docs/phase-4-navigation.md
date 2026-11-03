# Phase 4: protected map access and job-only navigation

Phase 3 was reviewed, its 73 tests/types/builds passed, and its 18 intended files
were checkpointed in `383b076` before Phase 4 began. No unrelated or protected
map files were included. The latest Phase 4 approval explicitly excludes the
optional map-state seam/per-job persistence suggested in the original proposal.

## Navigation behavior

- Initial load, Recent Jobs, and New Job have no sidebar or navigation-menu
  button. The main panel occupies the entire available width.
- Job routes retain the existing navigation groups, six sections, Review Audit,
  Recent Jobs, and New Job. Dashboard cards and next/previous controls remain.
- Expanded navigation is 208px wide. Collapsed navigation is a 68px icon rail,
  recovering 140px for the workspace. Icon links have accessible names, active
  states, and optional native tooltips; no hover is required.
- The 44px expand/collapse button stays at the top of the rail. At short heights,
  only the links scroll. The rail reserves enough width for comfortable targets
  even when a desktop scrollbar is present.
- The user approved automatic defaults until an explicit choice: expanded above
  900px and collapsed on portrait tablets. An explicit preference wins across
  sections, orientation changes, and reloads.
- Phone widths (600px and below) use a temporary navigation panel, replacing the
  content area while keeping the job header visible. It closes on selection,
  Escape, or leaving phone width, without overwriting the tablet preference.
- New Job includes a non-destructive Recent Jobs link; existing Cancel/discard
  behavior and in-memory draft retention are unchanged.
- Browser history and encoded job URLs retain their existing semantics. Changing
  jobs never changes the internal ID of another job or transfers map data.
- The fixed viewport, navy/blue styling, typography, and comfortable controls are
  preserved. A 140ms width transition honors `prefers-reduced-motion`.

## UI preference storage

The only new persistent value is localStorage key
`audit-app.audit-ui.sidebar.v1`, whose values are `expanded` or `collapsed`.
An absent key means automatic orientation defaults, not an explicit choice.

This key is separate from the map and from audit IndexedDB data. Reads and writes
are guarded, invalid values produce an error, and failures display a dismissible
notice and log a warning. Navigation still works in memory. Other tabs' preference
changes are observed through the storage event. No job schema, repository,
dependency, API, or technical audit data changed.

## Layout and return flow

LAYOUT now presents a dedicated Home Layout access screen rather than a generic
future-form placeholder. The active audit identity stays in the shell, with a
fixed Dashboard return action and Testing/Review section navigation.

**Open Home Layout** is an ordinary relative `./index.html` link using a new tab
with `noopener noreferrer`. It does not reuse a named drawing tab, pass job data
or IDs, embed the map, add an opener bridge, or change the original entry point.
The relative URL also works under a deployment subpath.

The screen explains that:

1. The map is **not linked to this job** and opening it does not load a job layout.
2. JSON Save/Load remains manual; save the drawing before closing its tab.
3. Nothing transfers automatically to the audit record.
4. Return by switching back to the audit tab, then using Dashboard or another
   section. The map's own history-based return control is unchanged and not
   job-aware.

The map remains an independent, protected document. Its code, styles, canvas,
tools, gestures, floor controls, state, persistence, routing, PWA files, and
production JavaScript/CSS bytes are unchanged.

### Recommendation for a separately approved future phase

Define a versioned map snapshot contract and explicit job-owned Save/Load
operations before introducing any association. Require stable job/snapshot IDs,
revision checks, conflict/error handling, a tested map-side adapter, and explicit
return semantics. Preserve the standalone manual workflow. Such work requires
separate approval for map changes, migration/recovery design, and full drawing,
gesture, export, cross-job, and persistence regression tests. This phase adds
none of that behavior and does not promise map offline or automatic-save support.

## Files

| Status | Files | Purpose |
| --- | --- | --- |
| Added | [LayoutWorkspace.tsx](../src/audit-shell/LayoutWorkspace.tsx) | Safe map entry, limitations, save/return guidance. |
| Added | [useSidebarPreference.ts](../src/audit-shell/useSidebarPreference.ts) | Versioned UI preference, automatic defaults, explicit failures. |
| Modified | [AuditShell.tsx](../src/audit-shell/AuditShell.tsx), [Icon.tsx](../src/audit-shell/Icon.tsx), [audit-shell.css](../src/audit-shell/audit-shell.css) | Job-only navigation, rail/drawer controls, accessibility, responsive layout. |
| Added | [auditNavigation.test.mjs](../tests/auditNavigation.test.mjs), [auditNavigation.browser.mjs](../tests/helpers/auditNavigation.browser.mjs) | Preference isolation and real-browser navigation/layout checks. |
| Modified | [auditDashboard.test.mjs](../tests/auditDashboard.test.mjs), [auditDashboard.browser.mjs](../tests/helpers/auditDashboard.browser.mjs), [auditShell.browser.mjs](../tests/helpers/auditShell.browser.mjs) | Layout contract tests and updated navigation expectations. |
| Added/modified | This guide, [README](../README.md), [tablet architecture](./tablet-application-architecture.md), [Phase 3 guide](./phase-3-dashboard.md) | Current behavior, permanent navigation rules, checkpoint, and future recommendations. |

## Preview and verification

The existing review server stays running:

- Audit application: **http://127.0.0.1:5191/audit.html**
- New Job: **http://127.0.0.1:5191/audit.html#/new**
- Original map: **http://127.0.0.1:5191/**

Open or create a job to use real job navigation and Layout. The explicitly
labeled `#/jobs/preview` route remains available for navigation-only review.
Local records and UI preferences are browser-profile/origin-specific.

Commands:

```sh
npm test
npm run test:audit:types
npm run build
npm run test:shell:build
npm run lint
```

77 Node tests pass, including all 12 original map tests. Strict audit/shell types,
both production builds, and the pinned map asset/PWA checks pass. No new lint
findings or dependencies were introduced; existing map warnings remain.

Browser verification covers application-level full-width screens, both sidebar
states, labels/touch dimensions, automatic and explicit preferences, refresh,
orientation, phone navigation, job-ID isolation, history, error states, and
existing creation/retry flows. Target tablets are 1024x768, 768x1024, 1180x820,
and 820x1180; additional checks cover desktop, phone, and reduced heights.
The final foreground-Chrome run passed 126 shell-page checks and navigation
checks across those four sizes plus 1440x900, 1920x1080, 390x844, 600x960, and
1024x500. Both rail states preserve comfortable targets and tablet card visibility.
Preference write failures, invalid reads, recovery, reduced motion, phone
skip-link/Escape focus, drawer closure during rotation, and a simulated 360px
keyboard viewport with a 42px offset also passed.
The map was opened from the production audit beneath `/auditapp/` in an isolated
Chrome profile: it rendered the original empty assessment, had a null opener
and no audit shell, and returning to the audit preserved the correct dashboard.

Run browser helpers on a separate development origin using
`/tests/fixtures/audit-jobs.html?dashboard-fixture`. Import
`/tests/helpers/auditNavigation.browser.mjs` and call `runAuditNavigationChecks()`.
Fixture data and screenshot profiles must never populate the user's review
origin. Physical iPad/Android keyboard and browser-chrome checks remain necessary
before field deployment.

Phase 4 was subsequently reviewed, revalidated, and checkpointed in `c4374b5`
before [Phase 5 Job Information](./phase-5-job-information.md) began. This guide
records the Phase 4 implementation and verification.
