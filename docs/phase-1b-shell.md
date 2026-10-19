# Phase 1B: isolated audit shell

This documents the Phase 1B checkpoint (`a02cfb3`). The later
[Phase 2 job workflow](./phase-2-jobs.md) replaces the Recent Jobs/New Job
placeholders while retaining the protected document/build boundary.

## Scope

Phase 1A is checkpointed in commit `9cdce5d`. This phase adds a tablet-first shell
only. Recent Jobs, New Job, Job Dashboard, Job, Building, Envelope, HVAC + DHW,
Testing, Layout, and Review Audit are navigable placeholders. Nothing reads or
writes the Phase 1A repository. There are no audit inputs, job creation,
completion calculations, submission actions, API clients, or map transfers.

The primary styling reference is the existing
[map screenshot](../design-references/current-map.png.png): navy typography, blue
controls, pale blue-gray surfaces, rounded borders, and Avenir-family typography.
The reference is named `current-map.png.png`, not `01-current-map.png`.
No reference file was renamed or modified.

## Documents and builds

- The original `index.html`, `src/main.tsx`, map source/CSS, PWA files, and
  `vite.config.ts` are unchanged.
- `audit.html` mounts only `src/audit-shell/main.tsx`. Its CSS is separate and
  additionally scoped under `.audit-document`.
- Hash navigation changes only the audit document. There is no iframe, shared
  React tree, map context, map keyboard listener, gesture handler,
  orientation lock, or map stylesheet import.
- `npm run build` runs the original Vite build unchanged, then
  `vite.audit.config.ts` builds only `audit.html`, retaining the existing output.
  Audit assets live in `dist/audit-assets/`; map assets stay in `dist/assets/`.
  Two independent bundles intentionally duplicate React instead of extracting a
  shared chunk that would change the protected map JavaScript.
- The shell does not register a service worker or use a manifest. **An existing
  same-origin map service worker can still control audit requests under its
  scope.** This phase does not change it or promise audit offline availability.
  Use a fresh local origin/port for isolated shell testing. Future PWA scope
  decisions require separate approval.
- The Layout placeholder offers an ordinary link to `./index.html` in a new tab
  with `noopener noreferrer`. No job identifier or data is passed. Map save/load
  remains manual JSON download/import. The map's existing Return To Job/history
  behavior is unchanged; no return workflow is added.

## Navigation and responsive behavior

| Location | Placeholder |
| --- | --- |
| `audit.html#/` | Recent Jobs |
| `audit.html#/new` | New Job |
| `audit.html#/jobs/preview` | Job Dashboard |
| `audit.html#/jobs/preview/job` | Job |
| `audit.html#/jobs/preview/building` | Building |
| `audit.html#/jobs/preview/envelope` | Envelope |
| `audit.html#/jobs/preview/hvac-dhw` | HVAC + DHW |
| `audit.html#/jobs/preview/testing` | Testing |
| `audit.html#/jobs/preview/layout` | Layout |
| `audit.html#/jobs/preview/review` | Review Audit |

`preview` is a navigation-only workspace marker, never a created or loaded
record. Other encoded opaque identifiers are preserved by links, but explicitly
shown as an unloaded workspace. Malformed/unknown addresses display a not-found
page instead of silently redirecting. Hash routes support reload, browser
Back/Forward, and static GitHub Pages deployments under a repository subpath.

Desktop/tablet landscape uses a sidebar. At 900 CSS pixels and below, a labeled
navigation disclosure replaces it; links remain large touch targets and collapse
after selection. It replaces the central workspace while open, without pushing
content below the viewport or introducing a gesture overlay.
The outer document is fixed to the available viewport. Only designated internal
panels scroll; safe-area and visual-viewport handling accommodate browser chrome
and keyboard space. See the permanent [tablet application contract](./tablet-application-architecture.md).
Navigation updates the document title, focuses the main heading, and resets the
content-panel scroll position. Active links use `aria-current`; icons are decorative.
A skip link and visible keyboard focus are provided. No fabricated job data,
completion percentages, connection status, or saved-state indicators appear.

## File inventory

New:

- `audit.html` — separate document.
- `vite.audit.config.ts` — separate production build with an isolated asset directory.
- `tsconfig.audit-shell.json` — strict shell/config type checking.
- `src/audit-shell/main.tsx` — audit-only React entry.
- `src/audit-shell/routes.ts` — typed route parsing and link generation.
- `src/audit-shell/Icon.tsx` — lightweight inline icons, no icon dependency.
- `src/audit-shell/AuditShell.tsx` — shell, navigation, and placeholders.
- `src/audit-shell/audit-shell.css` — independent responsive styling.
- `src/audit-shell/useAuditViewport.ts` — audit-only visual viewport sizing.
- `docs/tablet-application-architecture.md` — permanent fixed-viewport UI/UX contract.
- `tests/auditShell.test.mjs` — route and identifier regression tests.
- `tests/helpers/auditShell.browser.mjs` — reusable live-DOM browser checks.
- `tests/verifyShellBuild.mjs` — exact map asset/PWA preservation and build boundaries.
- `docs/phase-1b-shell.md` — this guide.

Modified:

- `package.json` — separate shell build/type-check and build-verification scripts.
- `README.md` — shell preview and verification instructions.

No dependencies were added or changed.

## Verification

Use Node.js 22.18+ or 24+ for the existing Node test runner:

```sh
npm test
npm run test:audit:types
npm run build
npm run test:shell:build
npm run lint
```

The build includes `npm run test:shell:types`. The asset verification intentionally
pins the original map's Phase 1A SHA-256 hashes. A future authorized map/toolchain
change must explicitly review and update that baseline, not silently regenerate it.

For repeatable browser checks, start a fresh Vite origin:

```sh
npm run dev -- --host 127.0.0.1 --port 5191 --strictPort
```

Open `http://127.0.0.1:5191/audit.html`, then run in the browser console:

```js
const { runAuditShellChecks } = await import('/tests/helpers/auditShell.browser.mjs')
await runAuditShellChecks()
```

Repeat at tablet portrait (768 x 1024), landscape (1024 x 768), and narrow
(375 x 812) viewports. The checks exercise all destinations, active links, headings,
focus, malformed/deep routes, disclosure dismissal, touch targets, horizontal
overflow, absence of forms, and the standalone map link. Also exercise keyboard
navigation, Back/Forward, reload, and a production preview under a subpath.
Browser checks run on a separate page/origin, never on the user's active map.

### Verified Phase 1B results

The fixed-viewport refinement was additionally verified at 1024 x 768,
768 x 1024, 1180 x 820, 820 x 1180, 1440 x 900, 375 x 812, and 768 x 400:
98 page checks passed with no document scrolling. Tablet Recent Jobs, dashboard,
and navigation fit their panels without scrolling. The short-height case is a
keyboard-space simulation, not physical-device keyboard certification.

- 61 Node tests pass: 12 existing map, 43 Phase 1A, and 6 shell routing tests.
- Phase 1A and shell strict TypeScript checks pass.
- Both production documents build successfully. Exact baseline map JavaScript
  and CSS hashes pass; the original service worker and manifest bytes match.
- The reusable browser suite passes 14 page checks at each of 768 x 1024,
  1024 x 768, and 375 x 812. Visible navigation targets are at least 44 x 44 CSS
  pixels, and there is no horizontal overflow.
- Additional checks cover keyboard disclosure/selection, the skip link, focused
  headings, Back/Forward, reload, and breakpoint widths of 320, 900, 901, 1200,
  1201, and 1440 pixels.
- Production destinations and deep-link reload work under `/auditapp/`.
  Only audit JavaScript/CSS load; the original map entry remains HTTP 200.
  Fresh audit origins have zero IndexedDB databases, localStorage keys, or
  service-worker registrations after navigation.
- New-code lint is clean. Existing map lint warnings and the original map
  large-chunk build warning are unchanged.
- Portrait and landscape production screenshots were captured with isolated
  headless Chrome profiles. Temporary preview servers/profiles are cleaned up;
  screenshots are retained outside the repository for review.

## Outstanding decisions

Phase 1A's unresolved domain and integration questions remain unchanged. Future
job context, repository wiring, forms, map association/return behavior, offline
strategy, and any PWA integration require their own approved phase. This shell
does not settle them or authorize Phase 2.
