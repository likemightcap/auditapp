# Phase 9B: Home Layout Overview

The existing `/layout` audit step now stays inside the shell and shows the current
job's saved levels in their saved order. The tile collection scrolls independently
of the fixed actions and workflow footer. Tiles open a read-only modal with the
entire floorplan. Missing layouts, layouts without levels, loading, storage errors,
and individual rendering errors are distinct states. Failed reads or individual
previews can be retried. The overview does not infer completion.

## Rendering and refresh

The existing PDF Live Preview captures the editor's SVG, rather than calling an
independent floorplan renderer. Phase 9B reuses that SVG scene and the exact PDF
style transform with Light Theme and Hide Grid, leaving dimensions, labels, and
utilities enabled. The only protected editor source change is exporting the
existing style function; its implementation, callers and PDF output path are
unchanged. Protected-map verification checks that exact one-line change.

At most one temporary, noninteractive frame renders floors sequentially. It
mounts the existing scene from a validated copy of the saved snapshot, without
the editor toolbar, map save session, or repository. The scene is cloned,
fitted to the SVG content bounds, and serialized as a static SVG with local
symbols embedded. The scene is then unmounted. The frame is removed when the
queue empties or the workspace closes. There is no PDF generation, persistent
image storage, change to the saved active floor, or map write.

Near-visible tiles request rendering. In-flight work is shared by key, and a
bounded document-memory cache reuses up to 16 completed previews. Keys include
job ID, layout ID, saved revision, floor ID, and rendering settings. Returning
from the editor reads the saved revision again; a different revision does not
reuse old previews. The modal reuses the tile's image, and tiles release their
object URLs on unmount or retry. A new audit document starts with an empty
memory cache. Detailed labels are easier to read in the enlarged view than in
thumbnails. The isolated scene code loads only when needed.

## Navigation and scanning

The persistent Layout shortcut is unchanged. **Open Home Layout** uses the same
job-specific, save-protected handler. **Return To Job** restores Layout Overview
when opened there, or the prior section/subsection when opened elsewhere. The
workflow footer still steps between Diagnostics & Safety, Layout, and Review.

**Scan Paper Layout** is visibly unavailable. See the
[deferred document scanning architecture](./company-administration-architecture.md#deferred-document-scanning).

## File inventory

- [Layout workspace](../src/audit-shell/LayoutWorkspace.tsx), [renderer, isolated
  frame and styles](../src/audit-shell/layout-preview/).
- [Shell routing](../src/audit-shell/AuditShell.tsx), [route descriptions](../src/audit-shell/routes.ts),
  [entry point](../src/audit-shell/main.tsx), [icons](../src/audit-shell/Icon.tsx),
  and [shared dialog hook](../src/audit-shell/useEditingDialog.ts).
- [PDF style export seam](../src/components/LeftToolbar.tsx) and
  [protected-map verification](../tests/verifyShellBuild.mjs).
- [Overview browser checks](../tests/runLayoutOverviewBrowser.mjs),
  [navigation/browser regression](../tests/runJobLayoutBrowser.mjs), and
  [rendering regression](../tests/auditDashboard.test.mjs).

No AuditJob, IndexedDB, or saved Layout schema changes.

## Verification

All 243 automated tests passed, along with both strict TypeScript checks, lint,
both production builds, and protected-map verification. Existing lint and
bundle-size warnings remain. The native overview runner verified four tablet
sizes with both rail states, the existing PDF Live Preview, saved revision
refresh, invalid and empty data, and object URL cleanup. The Job/Layout
regression and 420-check tablet rollout also passed.
