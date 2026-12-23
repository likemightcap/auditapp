# Redesign

The redesign changes presentation and entry. Calculations, validation, completion
rules, reports and stored measurements are unchanged.

## Style

- `src/shared/tokens.css` holds the colors, type and control sizes for every page.
  `src/audit-shell/shell.css` holds the audit frame.
- `src/shared/floorScene.css` is the only place that sets plan colors. It is
  embedded in every exported SVG, so the editor, PDF, Plans and overview match.
  Saved objects keep their stored color names. **White** text and ink draw dark on
  light plans and white on the dark PDF theme.
- `src/map-labels/floatingEditor.ts` places the compact editor for doors, windows,
  skylights, stairs and hatches. Rectangles, text and utilities keep the side panel.
- Artwork in `src/assets/illustrations` is rendered by `scripts/illustrations`. It
  shows a kind of assembly or equipment, never this property's condition.

## Audit record 16

`framing.type` (joists, rafters, trusses, studs, other) is optional on ceilings,
walls, floors and foundation assemblies. Older records migrate when opened. Builds
that expect schema 15 refuse a migrated record and leave it unchanged.

## Nameplate scanning

**Scan nameplate** is in the HVAC equipment and water heater editors.

1. `NameplateScanner.tsx` opens a photo, with rotate and drag-to-crop.
2. `enhance.ts` evens out glare and shadow.
3. `recognize.ts` runs Tesseract twice in a worker.
4. `src/domain/nameplate/parse.ts` turns text into candidate values.
5. `applyNameplate.ts` writes only the values the auditor confirms. **Save** is
   still required.

Printed values with high confidence start selected. Decoded or uncertain values, and
anything that would replace an existing entry, need a deliberate tap. A year decoded
from a serial number sets the approximate age, not the installation year.

The engine and English data (about 7 MB) are part of the build. They are cached about
15 seconds after startup once the service worker is active. No photo or text leaves the
device, and the photo is not saved. Tesseract and Tesseract.js are used under the
Apache 2.0 license. The packaged language data is MIT licensed. Accuracy has only been
checked on synthetic labels.

## Checks

These use the isolated Vite server on port 5193 and the disposable browser on port 9237.

- `runDesignRolloutBrowser` checks every audit page at six sizes.
- `runDrawingBrowser`, `runMarkerZonesBrowser`, `runModel3dBrowser`,
  `runLayoutOverviewBrowser`, `runReportBrowser`, `runReviewBrowser` and
  `runDiagnosticsBrowser` cover the workflows.
- `runCleanupPass2Browser`, `runCleanupPass3Browser`, `runDesignSystemBrowser`,
  `runEnvelopeRefinementBrowser` and `runJobLayoutBrowser` already failed before the
  redesign. They look for controls that no longer exist.
