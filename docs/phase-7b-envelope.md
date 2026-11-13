# Envelope systems (Phase 7B)

The Walls, Windows & Doors, Floors and Foundations tabs use compact summaries and isolated edit
dialogs. Cancel does not change the job. Save/delete uses the same revision-checked, atomic
job-and-measurement-settings transaction as Attics & Ceilings; failed saves keep the modal open.
Each system and insulation assembly has a stable internal ID. No map drawing data is edited here.

Audit record schema 5 adds optional location and width/height observations to window and
skylight records, and optional width/height to door records. On read, schema 4 records receive
unanswered fields without changing existing observations or IDs; schema 1–3 records migrate
through their existing steps first. Measurement-settings schema 3 adds optional map object
associations for walls and openings. Schema 1 and 2 settings decode with an empty association
list; no IndexedDB object store or map document migration is required. Associations identify
the job's layout, revision, object type, floor and object, and are validated transactionally
against the current saved layout when created.

Wall segment associations do **not** establish wall area, height or opening deductions. Enter
wall area manually. Repeated cavity and continuous insulation layers can record material,
thickness, R-value, condition and coverage percentage; cavity coverage in square feet is
derived only when wall area and coverage percentage are both measured.

Verified Home Layout window and door opening-area reports can be selected and explicitly
applied to the total area field; manual values remain distinct. Skylight area, missing or
ambiguous opening geometry, and energy characteristics require auditor observation. The
conditioned floor area **above** a garage (not garage footprint) is the only automatically
supported floor-insulation area. Other floor adjacency and foundation dimensions need manual
measurements. The Building module remains the authority for foundation distribution percentages.
Mapped objects can be intentionally reused with explicit opt-in; previously used objects are
indicated in selection lists. No new geometry or Snugg Pro mapping assumptions are introduced.

Foundation assemblies describe basement, crawlspace, rim-joist and slab insulation. Rim-joist
linear length is never treated as area without dimensions. Slab insulation location is currently
captured in assembly notes; a dedicated canonical location field would require a subsequent
schema change. Observation states remain distinct from measured zero.

## Field-entry refinement

The assessment modals now use type-derived headings and summaries rather than asking auditors
to duplicate a location/identifier. Existing identifiers and observations remain in saved
records. The wall Construction selection replaces the redundant Framing control; previously
recorded framing remains stored separately, with an in-form note so a conflicting value is
not silently treated as Construction.

New wall systems have one cavity insulation configuration and may have one continuous
configuration. New attic insulation-area and floor-assembly records similarly use one
configuration; auditors create separate records for differing conditions. Older records with
multiple saved configurations remain editable and intact, with an explicit compatibility
notice. No schema migration or deletion of historical insulation observations is needed.
Short choices use buttons; long choices use dropdowns. Special field observations remain
available contextually rather than through persistent state selectors.

Windows and skylights use Glazing/Frame, U-factor/SHGC, and Count/Notes rows; exterior doors
use Door type/Glass coverage and Count/Notes. Historical opening dimensions, orientation,
area, overhang, location and map references are preserved without being shown in the normal
assessment form. A current, matching job layout provides the mapped window count from the
existing Home Layout report and the skylight count from saved skylight objects. The first
whole-home record can start with this count; subsequent systems remain unallocated until
entered, and the overview compares the recorded total with the mapped total without blocking
completion. Manual count edits remain authoritative. The map schema does not distinguish
exterior from interior doors, so exterior-door counts always require auditor entry; its
unqualified total door count is **not** prefilled.
