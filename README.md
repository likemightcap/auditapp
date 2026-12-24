# Home Audit

A tablet-first home energy audit app with a built-in floor plan editor and 3D model.
It runs entirely in the browser and works with data stored on the device.

- [Audit app](https://likemightcap.github.io/auditapp/audit.html) (My Jobs)
- [Standalone Home Layout](https://likemightcap.github.io/auditapp/index.html). The Layout
  button inside a job opens that job's saved map.

## Using it

On iPad Safari, use Share > Add to Home Screen. On Android Chrome, use the browser menu >
Install app or Add to Home screen. To update, finish editing, close every open tab and
installed instance, then reopen online. Open tabs are never reloaded by force.

Jobs, layouts, notes and photos are stored locally in the browser. There is no cloud sync,
authentication or automatic backup. The public beta is for synthetic test data only.
Camera capture and PDF viewing or downloads depend on device and browser support.

## Development

Requires Node.js 22.18+ or 24+.

```bash
npm ci
npm run dev                  # open /audit.html
npm test
npm run test:audit:types
npm run build                # type checks, then the map and audit builds
npm run test:shell:build     # guards protected map sources and assets
npm run preview
```

Pushing to `main` builds and publishes to GitHub Pages.

[The documentation index](./docs/README.md) lists the current design, data and workflow notes.

## Cape Cod ceilings

Choose **CAPE COD (VERTICAL)** or **CAPE COD (HORIZONTAL)** in a rectangle's
Ceiling Type menu. Vertical divides the footprint into left/center/right sections;
horizontal divides it into top/center/bottom sections. The center is flat at HIGH,
and the two outer sections slope evenly from HIGH at the dotted dividers to LOW
at the outside edges. HIGH must be at least LOW.

The center starts as close to 50% of the cross-section as whole-foot section
sizes allow. For example, an 18-foot span starts with 5-foot outer sections and
an 8-foot center. If fractional outer sections are unavoidable, the center
still starts at a whole-foot size. Existing saved divider positions are preserved.
All three sections remain at least 2 feet wide, requiring a minimum cross-section
of 6 feet. In focus mode, drag either divider to move both symmetrically in
1-foot increments. Arrow keys also move a focused divider. Movement is clamped
at the 2-foot limits, even when reaching a limit requires a fractional last step.
While dragging, live measurements show each outer section's edge-to-divider
distance and the center's divider-to-divider distance. Vertical ceilings show
section widths; horizontal ceilings show section heights. Measurements use
decimal feet (up to two decimal places) and disappear when the drag ends or is
canceled.
Rectangle resizing and orientation changes preserve the center proportion,
subject to those minimums. Cape Cod is available on rectangular footprints,
not polygonal bump-outs; attic floors keep their existing ceiling controls.

The full footprint counts toward area unless excluded/unconditioned. Volume is
`center area * HIGH + combined sloped area * (HIGH + LOW) / 2`.
Project calculations integrate the actual height in each footprint cell, so
overlapping rectangles retain the existing topmost-rectangle precedence.
Ceiling settings and divider proportions are saved with the rectangle and
included in JSON exports; the dotted dividers and ceiling annotations also
appear in PDF exports.
