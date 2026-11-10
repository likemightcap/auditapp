# Phase 7A: Attics & Ceilings

The active-job Envelope document has five always-visible, wrapping subsection
tabs. Only Attics & Ceilings is editable in this phase. The other four tabs are
placeholders; no map drawing or classification logic was changed. The mockup-
inspired overview puts entrance summary cards first, followed by a two-column
Flat, Slope, Knee Wall, and Vault category grid. Category area and source notes,
coverage, and insulation-area rows are compact; full editing is in native
dialog modals with an internal scroller and fixed actions. Cancel or Escape
discards modal-only changes; Save atomically persists the record.

Flat uses the existing Phase 5C **net Flat** measurement, which deducts only
applicable contained storage already accounted for by the map adapter. Slope
and Vault use the adapter's existing classified area totals. The separate
storage deduction is shown for context, never subtracted a second time.
Ambiguous geometry is reported for review, not assigned a fabricated area.
Knee Wall extraction searches all relevant saved floors. A clearly labeled
Flat Knee Wall may have a defensible surface union; vertical walls without
height cannot borrow a floorplan footprint as their insulation surface.
Unclassified Knee Wall presets likewise require manual coverage. Subtype is
an explicit per-ceiling Flat/Vertical observation and remains independent of
the map object; unknown source geometry is never assigned a made-up value.
Category overrides remain independent of map revisions and retain their exact
stored precision; Use Layout Value clears an override. A stored range is
displayed as a range and cannot be treated as an exact coverage total. Normal
forms omit technical revision identifiers.

Ceiling assemblies and entrances use stable canonical IDs. Each ceiling
record can hold multiple insulation layers; location, area, material, thickness,
R-value, condition, framing, and optional map-object references remain
separate from the geometric category total. The optional links retain layout
ID, revision, and referenced objects in measurement settings. Checkboxes list
the real saved rectangle name, floor/object IDs, and measured area when valid.
Selecting several uses the existing floor-scoped geometry union and applicable
Flat storage deduction, not a sum of overlapping rectangles. The Total option
selects the same rectangle set, not a separate geometry record. Already-used
objects require the explicit intentional-reuse toggle; existing links are
not treated as conflicts with themselves. Manual coverage edits retain links
and show a neutral difference from the current mapped union. A new record is
assigned to an attic only if exactly one attic already exists; with multiple
attics, an explicit association can be selected. No fictitious attic is
created for a job with no attic records. The existing ceiling types outside
Flat/Slope/Knee Wall/Vault are preserved but excluded from these totals.

Coverage sums known entered assembly areas without rounding intermediate
values. Unentered area is not zero. When different assemblies link the same
map object, the UI flags an ambiguous allocation and withholds a remaining
area rather than double-counting it as known. Manually entered assemblies
have no invented overlap assumption. Geometry alone cannot determine
insulation coverage or resolve all overlapping assemblies.

The IndexedDB database version remains 3. Audit record schema 3 migrates on
read to schema 4 by adding an unanswered Knee Wall subtype to each existing
ceiling; measurement settings schema 1 migrates to schema 2 with an unanswered
Knee Wall override. Existing observations, IDs, revisions, and links are
retained. A revision-checked transaction saves job and settings atomically,
rejects invalid new map links, and rolls back both on failure. Modal changes
stay local until Save, with errors retained for retry and conflicts requiring
explicit latest-version review. Navigation to Layout flushes
pending attic edits first. Edits are local to the browser: there is no server
synchronization or API mapping. Other Envelope subsections and completion
rules are deferred.
