# Phase 9B: Home Layout Overview

The existing `/layout` audit step now stays inside the shell and shows the current
job's saved levels in their saved order. The tile collection scrolls independently
of the fixed actions and workflow footer. Tiles open a read-only modal with the
entire floorplan. Missing layouts, layouts without levels, loading, storage errors,
and individual rendering errors are distinct states. Failed reads or individual
previews can be retried. The overview does not infer completion.

## Uniform framing and refresh

Layout Overview tiles, their enlarged read-only views, PDF Live Preview, and
the downloaded PDF now share the same project coordinate frame. Saved floors
store absolute coordinates for their entities and wall points; they do not
store independent origins or floor transformations. Duplicating a floor copies
those coordinates. The renderer preserves any offsets that were drawn.

A temporary, noninteractive frame renders the existing Workspace SVG from a
validated project copy without mounting the editor toolbar, save session, or
repository. It measures each populated floor's SVG group in world coordinates
with the grid and editor-only overlays removed and all export-visible
decorations enabled. The shared frame combines the minimum and maximum X and Y
across all levels, including dimension guides, rendered labels, openings, and
utilities. It fits the union into a 1000 × 750 viewport with a 24-pixel margin,
two world units of extra clearance on every side, and a maximum 40 pixels per
world unit. Blank levels do not pull the frame toward the origin; an entirely
blank project gets a stable default frame. One translation and zoom are
applied to every SVG clone, independent of export style. When enabled, the grid
is redrawn over that viewport and thinned to a world-grid multiple only when
individual lines would be less than one pixel apart.

The overview keeps Light Theme, Hide Grid and two columns, with dimensions,
labels and utilities visible. Near-visible tiles request static SVGs with
embedded local symbols. The modal reuses the tile's image. Bounded in-memory
caches hold shared frames by job, layout and saved revision and up to 16 SVGs
by the same revision plus floor and style. Changing the outer bounds of any
floor and saving the layout invalidates all previews, even those of unchanged
floors. Iframes and object URLs are released when no longer needed. Thumbnails
do not generate PDFs or store screenshots.

PDF Live Preview uses the current editor snapshot rather than the last saved
revision. Export uses the same framed SVGs, retains the existing styling and
visibility controls, and rasterizes each floor at 2×. Each floor now gets its
own US Letter portrait page so the drawing has the same 4:3 size and position
from page to page. Floor names, saved order, the compass and the details report
are retained. The compass sits outside the image so it cannot cover geometry.
Neither preview nor export changes the interactive camera, selected floor,
selection, or saved layout. Export-only views still omit temporary drawing
overlays and supporting-floor ghosts. A distant feature reduces the size of
every floor by design; use the enlarged view for detailed labels.

## Navigation and scanning

The persistent Layout shortcut is unchanged. **Open Home Layout** uses the same
job-specific, save-protected handler. **Return To Job** restores Layout Overview
when opened there, or the prior section/subsection when opened elsewhere. The
workflow footer still steps between Diagnostics & Safety, Layout, and Review.

**Scan Paper Layout** is visibly unavailable. See the
[deferred document scanning architecture](./company-administration-architecture.md#deferred-document-scanning).

## Active-job header

The duplicate property toolbar is removed, not hidden. The property overview
starts at the top of the active-job workspace and the additional space is given
to the assessment panel. My Jobs remains labeled in the rail, including when
it is collapsed, and uses the existing save guard. Take Photos, Add Photos and
Add Note remain in section headers. Important save feedback still appears
compactly with the property identity and through the existing contextual
save/retry controls. Nothing changes about job-level photo associations or
persistence.

## File inventory

- [Project framing, isolated SVG renderer, and frame client](../src/layout-export/)
  implement the shared export-only path.
- [Home Layout entry point](../src/main.tsx) starts the renderer instead of
  the editor only in a floor-preview iframe. This also works in the standalone
  map build, without requiring the audit shell build.
- [Home Layout toolbar](../src/components/LeftToolbar.tsx) sends project
  snapshots to the renderer, rasterizes the framed scenes, and places the
  results in one fixed drawing box per floor page.
- [Layout Overview](../src/audit-shell/LayoutWorkspace.tsx) and its
  [preview cache](../src/audit-shell/layout-preview/previewRenderer.ts) use the
  audit document's isolated frame. [Job property context](../src/audit-shell/jobs/JobContext.tsx)
  and the [audit shell](../src/audit-shell/AuditShell.tsx) preserve property
  identity and important save feedback.
- [Protected-map verification](../tests/verifyShellBuild.mjs) pins the exact
  approved bytes of both changed map files; other protection is unchanged.

No AuditJob, IndexedDB, or saved Layout schema changes.

## Verification

The 245 automated tests, strict TypeScript, lint, both production builds, and
protected-map verification passed. Existing lint and bundle-size warnings remain.
Chrome tested four tablet sizes with both rail states, same-size and offset
levels extending in opposite directions, a basement, addition, upper floor,
empty attic and partial level. It compared actual SVG transforms and visible
bounds, verified PDF Live Preview and style controls, inspected the downloaded
PDF page dimensions and image placement, and checked project revision refresh,
unchanged camera and saved geometry, and fixed viewport behavior. A separate
browser regression verified that the collapsed rail's My Jobs link blocks
navigation on save failure, that inline failure feedback stays visible, and
that retry succeeds without losing the draft.
