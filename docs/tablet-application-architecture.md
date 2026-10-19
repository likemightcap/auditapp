# Permanent UI/UX contract: fixed-viewport tablet application

This is a project requirement for every current and future audit screen. It
supersedes earlier scrolling-page guidance. It does **not** authorize any changes
to the protected standalone map.

## Layout ownership

- The audit document never scrolls horizontally or vertically. The shell occupies
  the available viewport, using `100dvh` with a visual-viewport adjustment for
  browser chrome and on-screen keyboards. Safe-area insets are inside this box.
- The application header, navigation, page heading, and primary actions remain
  stationary. Flex/grid ancestors use `min-height: 0`, `min-width: 0`, and explicit
  remaining-space allocation; content must not expand the outer shell.
- `.audit-workspace` owns the remaining space. Use **one** deliberate vertical
  `.audit-scroll-region` for the active form, list, or content panel. If a module
  supplies a scrolling body and fixed action bar, disable scrolling on the
  surrounding workspace. Never stack competing nested scrollers.
- Recent Jobs, New Job, and initial application load have no sidebar or empty
  sidebar column. They occupy the full available application width.
- Job routes provide expanded navigation or a 68px icon rail. The toggle remains
  stationary; links can scroll independently only when their space requires it.
  Rail destinations retain accessible labels and at least 44px touch targets,
  including when a desktop scrollbar is present.
- At phone widths (600px and below), temporary navigation replaces the content
  workspace while open rather than pushing it below the viewport or exposing
  hidden controls to keyboard focus. Escape closes it and restores menu focus.
- The selected job's address/customer header stays outside that replaceable
  workspace, including while phone navigation is open. Exceptionally long
  identity text is readable in its own bounded, keyboard-focusable region; it
  must not expand the document or hide primary navigation/actions.
- Modal content may scroll inside the modal. Its primary actions remain visible.
- Route changes reset the content panel, not the browser document. Keep title
  updates, heading focus, keyboard navigation, and selected-state indicators.

## Tablet-first presentation

Target 1024 x 768, 768 x 1024, 1180 x 820, and 820 x 1180 CSS pixels first.
Recent Jobs' empty state, the dashboard, and navigation should fit without
scrolling at these sizes. Long job lists/forms may scroll internally. Desktop
and phone layouts must remain usable but are secondary.

Retain navy/blue branding, readable typography, compact comfortable spacing,
clear panel boundaries, subtle borders/shadows, and stable alignment. Adapt grids
and remove redundant decoration before consuming more screen space. Do not
shrink touch targets below 44 x 44 CSS pixels or reduce form text below 16px.
Do not hide essential actions or introduce horizontal page overflow to fit data.

## Keyboards, orientation, and accessibility

The audit-only viewport hook follows `visualViewport` resize/offset changes at
normal zoom. It scrolls a focused field into its **internal** panel when keyboard
space shrinks. Compact-height mode removes secondary chrome, not input labels or
primary actions. Native pinch zoom is not disabled or continually relaid out.
The document advertises `viewport-fit=cover` and `interactive-widget=resizes-content`;
the visual viewport path covers browsers that ignore the latter.

Do not globally cancel touch/keyboard/gesture events or lock orientation. Verify
rotation without losing input values or creating scroll jumps. Physical iPad and
Android keyboard/browser-chrome checks remain necessary before field release;
desktop viewport emulation alone does not prove device behavior.

## Required regression checks for every feature

- Document/body scroll dimensions do not exceed client dimensions; page offsets
  stay zero, including after focusing fields and navigating.
- All primary actions and navigation are visible or reachable through their
  intended internal panel. Inputs and buttons remain comfortable.
- Tablet dashboard/empty-state panels do not overflow at the four primary sizes.
- Long content scrolls internally while surrounding chrome stays in place.
- Rotation, short keyboard-height viewports, desktop, and narrow phone sizes work.
- The map source, entry, styles, gestures, persistence, routes, PWA files, and
  byte-for-byte production JavaScript/CSS baseline remain untouched.

Apply this contract to Recent Jobs, New Job, Job Dashboard, Job, Building,
Envelope, HVAC + DHW, Testing, Layout placeholders, Review Audit, and all later
forms/workflows. No feature phase can relax it silently.

## Shared job context

Use one repository-backed active-job read for the persistent header and module
content. Invalidate previous results synchronously when the selected route
changes, reject mismatched record IDs, and suppress late responses. Missing or
unreadable records must clear identity and expose the appropriate error/retry
state, not a different job's data. Keep unsaved New Job drafts outside the
active-record lifecycle. See the [Phase 3 implementation](./phase-3-dashboard.md).

## Navigation preferences

With no explicit preference, job navigation defaults to expanded above 900px
and collapsed at tablet portrait widths. An explicit choice overrides those
defaults across routes, orientation changes, and reloads. Phone drawer state is
temporary and never overwrites the tablet preference; leaving phone width closes
the drawer. Sidebar transitions are brief and honor reduced-motion preferences.

The versioned `audit-app.audit-ui.sidebar.v1` localStorage key stores only this
UI preference. It is not audit technical data and never uses map keys or audit
IndexedDB records. Failed reads/writes must show a visible notice and log the
failure; navigation remains usable in memory. See [Phase 4](./phase-4-navigation.md).
