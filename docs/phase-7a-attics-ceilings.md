# Phase 7A: Attics & Ceilings

The active-job Envelope document has five always-visible, wrapping subsection
tabs. Only Attics & Ceilings is editable in this phase. The other four tabs are
placeholders; no map drawing or classification logic was changed.

Flat uses the existing Phase 5C **net Flat** measurement, which deducts only
applicable contained storage already accounted for by the map adapter. Slope
and Vault use the adapter's existing classified area totals. The separate
storage deduction is shown for context, never subtracted a second time.
Ambiguous geometry is reported for review, not assigned a fabricated area.
Category overrides remain independent of map revisions and retain their exact
stored precision; Use Layout Value clears an override. A stored range is
displayed as a range and cannot be treated as an exact coverage total. Normal
forms omit technical revision identifiers.

Ceiling assemblies and entrances use stable canonical IDs. Each ceiling
record can hold multiple insulation layers; location, area, material, thickness,
R-value, condition, framing, and optional map-object references remain
separate from the geometric category total. The optional links retain layout
ID, revision, and referenced objects in measurement settings. A new record is
assigned to an attic only if exactly one attic already exists; with multiple
attics, an explicit association can be selected. No fictitious attic is
created for a job with no attic records. The existing ceiling types outside
Flat/Slope/Vault are preserved but excluded from these totals.

Coverage sums known entered assembly areas without rounding intermediate
values. Unentered area is not zero. When different assemblies link the same
map object, the UI flags an ambiguous allocation and withholds a remaining
area rather than double-counting it as known. Manually entered assemblies
have no invented overlap assumption. Geometry alone cannot determine
insulation coverage or resolve all overlapping assemblies.

The existing IndexedDB schema version is unchanged: job records and measurement
settings already contain these fields. A new revision-checked transaction saves
both records atomically, rejects invalid new map links, and rolls back both on
failure. Text commits on blur or explicit Save; the editor retains failed or
conflicted drafts for retry or explicit review. Navigation to Layout flushes
pending attic edits first. Edits are local to the browser: there is no server
synchronization or API mapping. Other Envelope subsections and completion
rules are deferred.
