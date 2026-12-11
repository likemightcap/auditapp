# Phase 12: App-wide refinement (onboarding, Building, HVAC zones, openings)

Audit schema 15. Records at schema 14 migrate on read; nothing is rewritten until the next save.

## New Job onboarding and Job section

- New Job collects **Job template** and **Job stage** (shown first, in their own panel), primary customer
  name, phone and email, the property address, audit date and auditor. Phone and email are stored as the
  primary contacts, so they appear in Job > Customer; auditor, audit date and stage appear in Job > Audit Details.
  The auditor is plain text for now; it will be prefilled from the signed-in account once accounts exist.
- **Job template replaces Job type.** `auditMetadata.jobTemplate` is set at creation and is not editable in the
  audit. The catalog (`jobTemplates`) holds one placeholder, "Standard Audit", until administrators can manage
  templates. Migrated jobs start with the template unanswered.
- Snugg Pro calls this field **Job Stage** (Lead, Audit, QA and so on), so the audit label is now "Job stage".
  The existing options are unchanged.
- **Results date** and **Job type** are removed from the schema. The **Program** subsection is removed from the
  audit; the saved `program` record is kept untouched (it is not shown or required) until funding programs are
  rebuilt under job management.

## Building

- **Average wall height** is the Home Layout average ceiling height, unrounded, and now populates for every
  ceiling type (as a suggestion with a verification note). It still accepts any manual value.
- **House length and width** keep populating for U-shaped and separated footprints (bounding rectangle,
  labelled as a suggestion). Rotated, wall-loop and conflicting-conditioning geometry still needs review.
- **Floors above grade** is derived from the conditioned First, Second and Third Floor levels in Home Layout
  (basements and attics are not counted) and can be overridden manually, for example 1.5.
- Conditioned area already includes conditioned basement levels (covered by a test). Occupants, bedrooms and
  bathrooms are the same fields in Job and Building, so they cannot drift apart.
- **Home type** offers Single Family Detached, Single Family Attached and Unknown. Attached adds **Attached
  home type** (Duplex, Townhouse / Townhome, 2-4 Unit Building, Other). Migration maps duplex, townhouse and
  2-4 unit records to Attached plus the specific type; manufactured and Other values stay visible as
  "(retained)" until a new choice replaces them.
- **Bath fans** (Systems): Yes/No, total fans, and fans needing proper venting and/or insulation. One or more
  improperly vented fans selects **Improper Exhaust Termination** in Testing & Safety (that button is locked
  while the bath fan answer drives it); setting the count to 0 or Bath fans to No clears it again. A finding
  the auditor recorded independently is never cleared by the bath fan fields.

## Envelope: Window Type / Skylight Type

"Window system" and "Skylight system" are now **Window Type** and **Skylight Type**.

Window and door types follow Home Layout. Each window carries `windowGlazing` and `windowFrame`; each door carries
`doorType` and `doorGlassCoverage`, using the audit's own option codes. Windows with the same glazing and frame
(doors: type and glass coverage) share one type with a count.

- Types are created, counted and removed automatically when the layout saves (in the same transaction) and
  when an older job is read. Layout-managed records are marked by `layoutSource`; their glazing/frame (door
  type/glass) and count are read-only in Envelope and every other field stays editable and is preserved.
- A hand-entered type with matching properties is adopted instead of duplicated; other hand-entered types are untouched.
- Windows without properties are the original double-pane vinyl windows. The default (press and hold the Window
  tool) now includes glazing and frame and applies to windows placed afterwards only.
- Sliding glass doors are always Glass / Patio Door with Mostly Glass / Full Glass and show these read-only.
  Doors have no default configuration; regular and double doors are set per door after placement.
- Home Layout does not distinguish interior from exterior doors, so door types count every door placed.

## HVAC zones

- **Zones can overlap.** A space can be in several zones; toggling it in zone mode changes only the active zone.
  Numbering is unchanged. Outside focus mode each zone keeps its inset outline; a space shared by several zones gets
  one outline per zone, each one layer further inset in zone order, and zone badges slide apart so they never overlap.
- **Load estimates** split a shared space evenly among the zones that serve that mode, so overlaps never inflate a
  total; heating and cooling are estimated independently and heating-only/cooling-only zones are excluded from the
  other mode. "Zoned" area counts each space once.
- The Load Allocation & Notes dialog always shows 25 / 50 / 75 / 100 and Other / Exact. An automatic estimate is
  selected when it matches a preset, otherwise prefilled under Other / Exact; entering any value makes it manual.
- The zone card no longer lists floors or space names. **Delete Zone** (zone) and **Delete** (equipment) sit at the
  bottom-right of expanded cards. Deleting a zone keeps its equipment as Not assigned; deleting equipment also deletes
  distribution only that equipment used (shared distribution stays, duct tests keep their data but lose the link).
- The Home Layout zone panel no longer lists rectangles. It has an **Equipment** list (type and location) that edits
  the same HVAC records: rows appear in the numbered zone in HVAC Zones with type and location filled in. Rows added
  in Home Layout can be removed there; existing equipment is deleted from HVAC Zones.

## Frozen map seams

Window and door panels and defaults live in the original map source, so these files joined the approved seams in
`tests/verifyShellBuild.mjs` with re-pinned hashes: `WindowModal.tsx`, `DoorModal.tsx`, `SlidingGlassDoorModal.tsx`,
`types.ts` and `editorReducer.ts` (plus updated `Workspace.tsx`, `LeftToolbar.tsx`, `BuildingMeasurements.ts` and
`BuildingBridge.ts`). The map stylesheet is unchanged.
