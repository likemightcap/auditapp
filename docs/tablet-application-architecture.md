# Permanent UI/UX contract: fixed-viewport tablet application

This is a project requirement for every current and future audit screen. It
supersedes earlier scrolling-page guidance. It does **not** authorize any changes
to the protected standalone map.

### Phase 8B visual direction and staged adoption

The [Phase 8B design system](./phase-8b-design-system.md) extends this permanent
contract with the approved reference direction: navy application rail, canonical
property overview, seven-step chevron workflow, cool layered surfaces, royal-blue
selected controls, gold progress accents and the stationary bottom-left Layout
dock. The approved A/B checkpoint is extended by the
[Stage C rollout](./phase-8b-stage-c.md): shared contextual workspaces across
Job, Building, Envelope and HVAC + DHW, unified major editing dialogs, and
consistent standalone job screens and placeholder/recovery states.

The integrated workflow replaces the separate dashboard stop. Opening a job
restores its last section/subsection or Job, without changing stable routes or
the map integration. Completion is **Progress not configured** until an actual
approved versioned policy is resolved. Photos/settings remain explicitly
unavailable; no synchronization or identity is invented.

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
At short keyboard heights, Job subsection tabs use four columns to avoid a
four-row phone grid consuming the form area. The redundant module heading and
secondary job metadata can hide; job identity, Layout, and primary navigation
remain available. Verify the focused field fits inside its internal panel,
not merely that the panel has a positive height.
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
- The protected map styles, gestures, calculations, tool definitions, PWA files,
  and original production CSS remain untouched. Phase 5B explicitly authorizes
  six narrow map integration seams and job-linked persistence; its JavaScript
  changes intentionally. Enforce that source allowlist and standalone
  compatibility with the [Phase 5B checks](./phase-5b-job-layout.md), not the
  pre-integration JavaScript hash.

Apply this contract to Recent Jobs, New Job, legacy dashboard redirects, Job, Building,
Envelope, HVAC + DHW, Testing, Layout placeholders, Review Audit, and all later
forms/workflows. No feature phase can relax it silently.

## Permanent subsection navigation and field-entry standards

These are shared standards, not authorization to implement later modules.

### Subsection navigation

Use compact **icon + short label** buttons instead of a subsection dropdown.
Reuse the audit-only [SVG icon set](../src/audit-shell/Icon.tsx) and
[SubsectionNavigation](../src/audit-shell/SubsectionNavigation.tsx). Do not add a
competing icon library, emoji, or dependencies just for cosmetic consistency.
Never change or borrow implementation from the protected map.

All subsection destinations must remain available in stationary navigation.
Across the connected modules, landscape uses a shared contextual card with
icon-and-label rows; its list may scroll internally only when height demands it.
The explicit Save now/retry area occupies a separate grid row below the list,
never overlapping its last item. Portrait uses a compact wrapping grid.
Keyboard-height views use a four-column wrapping grid and move Save now into
the top bar, preserving usable form space. Eight Job subsections remain available.
Do not introduce a horizontally scrolling strip or arrows that hide tabs.
Shared Previous/Next arrows supplement the contextual tabs in modules with
multiple subsections. They stop at the first and last subsection and use the
same selection and save behavior as the tabs. At keyboard height they move
beside the tabs. The global workflow footer still moves between primary modules.
Use compact icons beside or above short labels and adapt the column count at narrower
widths. Neither the tab grid nor the document may scroll sideways.

Every destination retains its icon, readable label and 44px touch target.
Use real tab/panel relationships, one selected tabstop, ArrowLeft/Right,
Home/End and visible focus.
Keep that state and pending drafts in the job's transient editing session.
Small keyboard-height layouts reduce spacing, not access to subsections.

### Control selection

| Field shape | Preferred control |
| --- | --- |
| 2-4 exclusive choices, including Yes / No | Segmented buttons or selectable tiles |
| 5-8 exclusive choices | Prefer compact wrapping buttons; compass grid for directions |
| Longer lists | Select; introduce search only when demonstrated necessary |
| Multiple selections | Selectable chips with explicit selected states |
| Dates | Native date/calendar control, unless device testing proves it inadequate |
| Year only | Century/range -> decade -> year buttons, with optional exact numeric entry |
| Telephone / email | Appropriate telephone / email input and keyboard hints |
| Whole counts / decimal measurements | Text-backed numeric input with numeric / decimal input mode |
| Common numeric values plus exact values | Preset + Other / Exact control |
| Optional long notes | Secondary/collapsed textarea |

Use [AuditFieldInput](../src/audit-shell/fields/AuditFieldInput.tsx) and its small
[shared controls](../src/audit-shell/fields/InputControls.tsx), not a second
form engine. Keep editable input text at least 16px. Labels and applicable
units remain visible; errors are announced at save/blur boundaries, not on
every keystroke. Units must be explicit for future measurements and must not
silently change an entered value.

### Dates, telephone strings and numbers

- Native date values are ISO `YYYY-MM-DD` strings. Never convert a calendar
  date through UTC/local timestamps. Support clearing to unanswered and
  validate actual calendar dates. Browser `badInput` is a transient error,
  not permission to erase a saved date. Incomplete native segments remain in
  the active control; after leaving the subsection the incomplete-date error
  remains, but browser-internal segment text cannot be restored. Complete or
  clear the date before saving.
- Phones use `type="tel"`, `inputMode="tel"` and `autoComplete="tel"`.
  Preserve the exact entered string, international prefixes and extensions.
  Offer conservative familiar-number formatting as a secondary preview,
  never a mask or a focus-time rewrite that changes cursor/selection.
  Unrecognized formats remain editable without speculative validation.
  Email uses its native type, email input mode and autocomplete.
- Whole counts use `inputMode="numeric"`; fractional measurements use
  `inputMode="decimal"`. Keep the raw draft as text while editing so decimal
  points and temporary invalid input are not discarded. Parse and validate
  the final value at the existing save boundary.
- Telephone numbers, ZIP/postal codes, identifiers, model numbers and serial
  numbers stay **strings** even if they contain only digits. Preserve leading
  zeros. Do not use native numeric fields for these identifiers.

### Preset + Other / Exact behavior

Approved shortcuts live in the
[central UI preset catalog](../src/domain/options/inputPresets.ts). They are
not persisted enums, required values, defaults, or integration mappings.
The control writes the actual canonical number. Existing exact values outside
the shortcuts automatically reveal exact entry and must round-trip unchanged.

Selecting **Other / Exact** opens/focuses the numeric field without inventing
an answer. Mode and raw draft survive subsection navigation in the current
tab. Selecting a preset replaces the effective answer and hides exact entry;
an earlier hidden custom value must never override it. Clearing exact entry
means unanswered, not zero. Zero and fractions remain valid when supported by
the particular field's verified validation rules.

Occupants, bedrooms, bathrooms, wall height, floors above grade, and garage
capacity now have approved entry shortcuts. Building uses buttons and reveals
exact entry only when needed. The 3+ garage-capacity action opens exact entry;
it must not silently store 3 for a larger or unspecified count.
Years owned remains a decimal input. Later HVAC sizes,
testing measurements and similar fields can reuse this pattern **after**
their units, increments and choices are verified. Do not invent heating
capacity defaults, technical assumptions or Snugg Pro mappings.

### Field meaning, ownership and persistence

Ordinary fields do not need a separate state dropdown. Preserve unanswered,
unknown, not observed, not applicable, zero and false distinctly. Keep existing
special states/reasons visible until explicitly replaced/reset. Technical
observation choices live within the primary choice control or a compact,
collapsed secondary action. Do not add persistent "Enter a value" dropdowns
below ordinary fields or permanent Unknown buttons to Building Yes/No groups.
Additional actions are opt-in per field, never automatically attached to every
input. Ordinary year fields have one primary picker; exact entry and observation
states belong inside it. Retain actions for technical observations and meaningful
conditional fields, and retain every saved special state and reason.
Re-selecting an active manual segmented answer clears it; unselected choices
mean unanswered, not No. Selecting a currently automatic Layout preset creates
an intentional manual override, even when numerically equal to the current map.

Map-derived values retain their original calculation, provenance/revision,
manual observation, and effective value separately. Show source/suggestion
status and offer **Use Layout Value**. Discrepancies are informational, not
completion failures; invalid geometry never becomes an automatic zero. Keep
provenance internally, not in expandable source panels or competing inputs.
Foundation totals are computed, not a button that declares completion.

### Permanent measurement display standards

These requirements apply to Building and all future Envelope, HVAC + DHW,
Testing, and Review Audit surfaces. Use the shared
[measurement formatter](../src/audit-shell/fields/measurementFormatting.ts),
[numeric input presentation](../src/audit-shell/fields/fieldInput.ts), and
[Layout source note](../src/audit-shell/fields/LayoutSourceNote.tsx); do not
create module-specific rounding or source-display systems.

| Quantity | Default display |
|---|---|
| Area | Nearest whole square foot |
| Length, width, wall/ceiling height | Up to one decimal |
| Percentage | Up to one decimal; no unnecessary trailing zeros |
| HVAC capacity | Whole Btu/h, with thousands separators |
| Temperature | Whole when exact, otherwise up to one decimal |
| R-value | Up to one decimal where needed |

Use grouping in formatted notes/readouts; editable numeric text stays ungrouped.
Years, dates, phone numbers, ZIP codes, IDs, and option codes are not measurements.
Do not pass them through measurement rounding. Other Building numeric measurements
use the shared decimal format; original entered precision remains available on
focus. Existing shared Job/household controls retain their established entry rules.

Formatting is strictly presentation. Never write a formatted number back during
render, focus, blur without editing, or a layout refresh. Keep raw manual drafts
while editing and reveal the exact stored manual precision on focus. Format
unfocused measurements, ranges, managed readouts, conflict-review text, source
notes, and differences consistently. Automatic inputs may show rounded values,
but merely focusing them must not create manual overrides.

Sum raw values before formatting a total once. Do not total rounded field
displays or change calculation/validation precision to match the UI. Existing
foundation validation remains authoritative; a rounded display is not a
completion declaration.

Use one unobtrusive note such as **From Home Layout · 1,578 sq ft**. Do not show
revision numbers, calculation IDs, object IDs, or expandable technical provenance
in normal audit forms. Preserve that information internally.

Manual overrides remain the effective values. When materially different, combine
source and discrepancy in one neutral note, for example **From Home Layout ·
260 sq ft · Manual value differs by 20 sq ft**. Use the shared display-difference
tolerance (half the displayed increment, with floating-point allowance); suppress
smaller differences. This tolerance controls presentation only, never validation,
completion, submission, stored values, or override precedence. Keep **Use Layout
Value** as a small accessible text action, not an outlined panel.

Average ceiling height is a suggestion for wall height, not an equivalent
measurement. Show **Home Layout average ceiling height · 8.2 ft**, without a
discrepancy warning for the auditor's chosen wall height. Preserve both values.
Likewise, garage footprint and conditioned floor above garage remain distinct;
do not label garage footprint as floor-insulation area.

Remove generic repeated instructions. Retain only concise technical guidance
that prevents an actual mistake, such as confirming the map's front-door
direction or interpreting shared-wall percentages.

Keep ownership/source presentation outside individual control implementations.
A managed/read-only value must expose **no** date picker, preset selector,
exact-entry override or editable segment. The patch/session ownership guards
still enforce this boundary, including conflict reapplication. Source labels
do not imply real synchronization or backend authorization.

Store only the existing canonical field values through the existing repository.
Control mode and incomplete-input metadata are transient, never added to the
AuditJob aggregate. Preserve serialized autosave, raw drafts, revisions,
error recovery, job isolation and existing compatibility tests.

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
