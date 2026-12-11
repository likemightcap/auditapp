# Phase 11: HVAC zones shared with Home Layout

HVAC & DHW now organizes heating, cooling and distribution around numbered
**zones**. The same zones are defined visually in Home Layout by selecting the
conditioned spaces each system serves. There is one set of zones per job: creating,
editing or removing a zone in either place is reflected in the other.

## Data model (audit schema 14)

| Record | Purpose |
| --- | --- |
| `hvacZones[]` | `id`, `spaces[]` (`floorId` + `objectId` of conditioned Home Layout rectangles), optional manual `heatingLoadPercent` / `coolingLoadPercent`, `notes`. |
| `hvacSystems[].hvacZoneId` | The zone a system serves (one zone per system). Zone spaces may overlap between zones. |
| `hvacSystems[].zoneHeatingSharePercent`, `zoneCoolingSharePercent` | A system's share of its zone's load, used only when several systems serve the same zone and mode. |
| `distributionSystems[]` + `hvacSystems[].distributionIds` | Unchanged. Distribution linked to two or more systems is shown once as shared distribution. |

- **Zone numbers are not stored.** A zone's number is its position in `hvacZones`
  (Zone 1, Zone 2, ...). There are no custom names. Spaces, equipment and
  allocations reference the stable zone `id`, so removing a zone renumbers later
  zones *together with* their spaces and equipment; nothing is re-associated with
  the wrong physical area.
- A Home Layout space may belong to several zones (see [Phase 12](./phase-12-app-refinement.md)); it is validated only that a zone does not list a space twice.
- Zones are stored in the audit record, never in map geometry. Zone editing does
  not change rectangle dimensions, labels, colors or metadata.
- Schema 13 records migrate on read: `hvacZones` is empty and existing equipment
  becomes **Not assigned to a zone**, keeping its saved equipment-level load shares,
  `zone` text and `zoneArea`. Nothing is deleted; equipment can be assigned to a zone
  later from the HVAC Zones list or the equipment editor.

Zone colors (Zone 1 orange, 2 violet, 3 magenta, 4 teal, 5 brown, 6 charcoal; zones
7+ reuse the palette with dashed outlines) avoid the map's blue, green, red, yellow
and white rectangle colors, the light-blue canvas and the amber duplicate-floor hatch.
Orange was chosen for Zone 1 instead of yellow because yellow is already a rectangle color.

## HVAC & DHW: Zones subsection

Heating, Cooling and Distribution are consolidated into **Zones**; **Water Heating**
is unchanged. Each zone is a collapsible card whose collapsed header shows the zone
number and color, mapped area, floors, equipment and heating/cooling load chips,
plus an attention count. Expanded, it shows:

1. Zone information: conditioned area from Home Layout, assigned spaces by floor,
   heating and cooling load served (estimate or manual), zone issues, and actions for
   load allocation/notes and **Assign spaces in Home Layout** (opens the map directly
   in zone mode for that zone).
2. Heating, Cooling, and Heating & Cooling equipment groups. Each system expands to
   key details, its own distribution, **Add distribution**, and **Share distribution**
   (link an existing distribution in the zone, e.g. a furnace and AC sharing ducts).
3. Shared distribution, listed once with the systems it serves.

Equipment recorded before zones (or not yet assigned) and distribution without
equipment appear in **Not assigned to a zone**. Saved locations pointing at the old
subsections open Zones, and general notes saved under the old subsections remain
editable in the Zones notes group.

### Equipment field order

The equipment editor keeps all existing fields and conditional logic, grouped as:

- **Serves**: zone chips (or Not assigned).
- **Equipment identification & configuration**: type, functions, location, airflow direction.
- Heating: **Fuel & equipment age** (fuel, manufacturer, installation year,
  approximate age) and **Equipment characteristics & capacity** (condensing /
  non-condensing, input capacity, output capacity).
- Cooling: **Equipment age** (age, manufacturer, installation year, shown once for
  single-identity equipment) and **Cooling capacity** (tons or Btu/h).
- **Load served**: zone load and, when needed, this system's share of it.
- **Additional equipment information**: model, serial, condition, venting,
  efficiencies, filter width, dimensions, distribution links and notes.

## Home Layout: zone mode

In a job-linked layout, a small yellow **ZONES** button beside the zoom/focus controls
opens zone mode (its badge shows the zone count). Opening it never creates a zone:

- the zone editor opens as a docked edit panel over the left toolbar, the same way the
  rectangle and other edit panels do;
- the real map stays in place and uses the map's focus dimming, with every conditioned
  space on the current floor left un-dimmed; floor tabs, zoom slider and frame control
  remain available, and pan/pinch work as usual;
- the panel lists zone tabs and **+ New zone** (next number), and for the selected zone
  shows conditioned area, share of the home, spaces by floor and unassigned area;
- tap a space to add or remove it from the selected zone; tapping a space in another zone
  moves it. Selections persist across floors, so a zone can span floors or part of one.
  The selected zone is filled and outlined in its color; other zones are dashed;
- **Save** re-reads the latest audit and changes only zone membership and new zones;
  equipment, distribution and allocations are preserved. **Cancel** discards. While zone
  mode is open the layout reports *Editing*, so Return To Job and page unload cannot
  silently discard the draft.

Outside zone mode, each zone is drawn as a thin inset outline in its zone color with one
numbered badge. Touching spaces of a zone on a floor are **welded into a single region**
(one outline, one badge at its top-left corner; courtyards stay as holes, separate
regions each get their own badge). Bump-outs keep their true outline. The standalone map
(no job) does not show zones.

### Zones in previews, reports and PDF export

The same welded outlines and badges are drawn on the layout previews in the audit app
(Layout overview tiles and enlarged view), in the Review PDF report floorplans, and in
the map's **Export PDF** tool and live preview. Export PDF has a **HIDE ZONES** option
(shown for job-linked layouts) that removes the zone lines and labels. Geometry and
markup come from `zoneOverlays` / `zoneOverlayMarkup` in
[zones.ts](../src/domain/hvac/zones.ts); the map document loads the saved zones through
[overlay.ts](../src/hvac-zones/overlay.ts). `ExportPdfModal.tsx` is a third pinned seam.

## Rectangle labels (square feet and dimensions)

Each map rectangle shows its square footage, then **W:xx x H:xx** in a slightly smaller
size, then its name. The old rule that hid the whole stack on small rectangles is replaced:
the labels shrink to fit (down to a minimum readable size). Rectangles too small even for
that get their name, square footage and dimensions in a stroke-only box on the outside of
the whole structure, with a leader line to the rectangle. Each box is measured against
everything drawn on the floor (linear-feet lines and labels, opening labels, utilities) and
against other boxes, and stays on the edge its rectangle is on, stepping outward past the lines (sliding along
the edge costs more than going out) until it is completely clear; only its leader line may
cross things. All of these are labels: **Hide Labels** in Export PDF removes the
text, boxes and leader lines. Layout logic lives in
[rectangleLabels.ts](../src/map-labels/rectangleLabels.ts) and is rendered by `Workspace.tsx`.

### Overhang and over-unconditioned-space labels

The brown square-footage label for an overhang or area over unconditioned space no longer
collides with the rectangle's own labels. When the region is (almost) the whole rectangle
(90% or more) the two numbers are the same, so only the rectangle's label is shown and the
hatch marks the region. Otherwise the brown label stays at the centre of its region when
that is clear, or moves to the nearest free spot inside the region (shrinking once if
needed); if nothing fits, the hatch alone marks it. See `placeOverflowLabel` in
[rectangleLabels.ts](../src/map-labels/rectangleLabels.ts).

### Map layer order

Bottom to top: grid, outside label boxes, linear-feet markers, rectangles, **zone outlines**,
windows / doors / skylights / utilities, **all labels** (rectangle square feet, dimensions and
names, ceiling boxes, overhang areas, opening sizes), your text, then the **zone number
badges**. Labels are drawn in one dedicated layer so no window or door can cover them, and zone
lines sit under openings. Labels on small shapes that would crowd the top edge are nudged
toward the middle (never below a ceiling box). The saved zone outlines are published by the
zone layer and drawn by `Workspace.tsx` ([zoneLines.ts](../src/hvac-zones/zoneLines.ts)); the
export preview inserts the same layers at the same heights.

## Load allocation

Where Home Layout spaces exist, each zone's heating and cooling percentages are
**estimated by conditioned area** relative to the home's mapped conditioned area
(the same 1 ft cell rule as the map, with later overlapping rectangles taking
precedence). Estimates are whole percentages that total 100% when all conditioned
space is zoned. They are labeled as estimates, not calculated loads.

- Heating and cooling are independent. A zone whose equipment does not provide a mode
  is excluded from that mode; a zone with no equipment yet is assumed to serve both.
- Manual zone percentages override estimates and can be returned to the estimate. The
  share not claimed by manual zones is distributed by area across the other zones, so
  overriding one zone keeps the total at 100% where possible.
- Estimates update whenever the map or zone assignments change; nothing derived is stored.
- Flagged, not silently completed: unassigned conditioned area, zones without spaces
  or equipment, spaces that no longer exist on the map, heating totals below 100%,
  totals over 100%, and unsplit loads when several systems serve one zone.
- Without a map, zones still work with manual percentages.

### Equipment-level load and Snugg Pro

Snugg Pro's HVAC records carry an equipment-level percent of load (heating must total
100%; cooling may be partial). `equipmentLoad()` in
[zones.ts](../src/domain/hvac/zones.ts) derives that value: the zone load when one
system serves the zone and mode, otherwise zone load × the system's share. Unzoned
equipment keeps its own saved load percentage. Zones, space membership, colors and
area estimates have no Snugg Pro equivalent and remain part of the local audit
dataset; existing type, fuel, capacity, efficiency and duct fields are unchanged.
There is still no live integration.

## Protected map seams

The map editor remains frozen except for two approved, pinned seams in
[verifyShellBuild.mjs](../tests/verifyShellBuild.mjs):

- `src/App.tsx` mounts `HvacZoneLayer` only for job-linked layouts.
- `src/components/ExportPdfModal.tsx` adds the Hide Zones option.
- `src/utils/calculations.ts` exports the existing `bumpOutWorldPolygon` (logic unchanged).

The zone layer lives in [src/hvac-zones](../src/hvac-zones) and injects its own CSS,
so the protected map stylesheet asset is byte-identical.

## Phases

1. **Done** – Domain model, migration, allocation and validation ([zones.ts](../src/domain/hvac/zones.ts), [tests](../tests/hvacZones.test.mjs)).
2. **Done** – HVAC Zones subsection, equipment field order, shared distribution, preference/notes/report mapping.
3. **Done** – Home Layout zone mode, persistent indicators, HVAC ↔ map deep link.
4. **Next** – Update the historical browser runners that still target the old HVAC tabs
   (`runDesignRolloutBrowser.mjs`, `runCleanupPass2Browser.mjs`, `runDesignSystemBrowser.mjs`);
   map Snugg Pro HVAC records when the integration is designed.

## Verification

`npm test` (includes [hvacZones.test.mjs](../tests/hvacZones.test.mjs)), `npm run test:audit:types`,
`npm run test:shell:types`, `npm run build` and `npm run test:shell:build`.
