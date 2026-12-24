# Home Layout in 3D

In a job, choose **Layout**. When a saved footprint is available, select
the **3D Exterior** snapshot or **Open 3D Model**. The snapshot uses the
viewer's default three-quarter camera and refreshes with the saved revision.
You can also choose **Open Home Layout**, draw a footprint or load a saved
map, then choose **3D Model** in the sidebar. Choose **2D Layout** to
resume editing or **Return to Job** to save and return to the audit.
Opening the viewer keeps the map, camera, floor selection, undo history and job
session mounted. Reopening it rebuilds the model from the current project.

| View | What to check |
| --- | --- |
| Exterior | Orbit the building, change the viewpoint, or isolate a layer by name. The eye hides just that layer. |
| Exploded | Adjust the spacing to inspect how the stories, covers and foundation overlap. |
| Section | Drag a front or side cut through the house. With all layers visible, toggle the thermal boundary trace. |
| Thermal | Inspect surfaces by adjacent space. Choose **Underside** to see floors over the garage, foundation and outdoors. |

**Plans** shows the floor drawings rendered by Home Layout. **Notes** lists
assumptions and warnings specific to this map. **Download models** offers a
house GLB, a thermal GLB when there is conditioned space, and a standalone HTML
viewer with the drawings embedded. The GLBs use metres and share an origin.
The HTML includes the job label and plans. Treat it like a copy of the drawing.

## Drawing special areas

- Choose **Porch/Patio** or **Car Port** for an open canopy with posts.
  The house wall beside it remains exterior. **Sunroom** adds translucent
  framed panels. Only individually placed openings enter the window count.
  **Kneewall** makes a low space that tapers toward the eave.
- For a double-height room, set the full ceiling height on the lower floor.
  On the upper floor, draw **Open Space** over the void and place the
  upper windows on its outside edges. Its unconditioned flag keeps it out
  of floor area and volume. The marker cuts through a copied rectangle too.
  The model continues the thermal boundary of the room below through the
  opening and omits the upper deck there.
- **Attic beside living space:** select a rectangle on a regular level and set **Use**
  to **Attic area**, then Flat, Slope, Vault or Storage Space. It counts toward attic
  insulation and leaves floor area, volume and HVAC zones. A separate attic level is
  still used for attic above the top floor.
- A new floor copied from the level directly below turns rooms over sloped, cathedral
  or Cape Cod ceilings into a **Vault** attic area. If a room is drawn through a raised
  ceiling, the overlap is shaded and Home Layout asks whether to **Make it attic**,
  leave it **Open to below** or **Keep as drawn**. Nothing changes until one is chosen.
- **+ New** → **Attic** defaults to copying the highest floor below.
  Sloped rooms copy as **Slope**. Cathedral and Cape Cod rooms copy as
  **Vault**. Other rooms copy as **Flat**. These are editable insulation
  labels. The 3D model matches the attic to ceiling planes by overlap.
- The label above a sloped, cathedral or Cape Cod ceiling sets the roof drawn over it.
  **Vault** is ceiling, framing and roof in one assembly. **Slope** and **Flat** raise
  the roof above the ceiling to show attic space that can be entered. That roof stays
  below the eave of a taller story beside it, and runs back into a larger roof it climbs
  toward. Its height is illustrative and changes no measurement.
- The editor, PDF preview and default PDF use a light blue background with
  one dot per foot. **Plans** and the audit Layout overview share the light
  theme with the grid hidden.
  On touch tablets the viewer follows Home Layout's landscape orientation.

## Framing and insulation

Exploded and Section show the framing and insulation recorded in **Envelope**:
the size and spacing of the framing, and the insulation type and thickness. The list beside the model marks each line **Recorded**,
**Partial** or **Assumed**. Anything not entered is drawn as 2x6 lumber at 24 in
on center with 6 in pink fiberglass batts.

- When a surface has several recorded areas, the largest one is shown.
- Floors use the record for over garage, over crawlspace or cantilever.
- Masonry and concrete walls are drawn solid.
- Framing between heated floors and rafters above a flat ceiling are illustrative.
- **Open in Envelope** saves the layout and opens the matching record. Selecting
  a wall, opening, attic or foundation part offers the same link. Downloads have
  no links.
- Construction never changes the thermal boundary, areas or volumes.

## Interpretation

- The model stacks footprints in the editor's floor order. Overlaps within a
  floor favor the last drawn area except for Open Space cutouts. Rectangles,
  bump-outs and a single closed wall loop are supported. Open wall lines,
  text and utility symbols stay in the plans. Adjacent conditioned areas share an open interior.
- An upper story rests on the rooms beneath it. For a sloped ceiling that is the low
  end, so a tall room with nothing above it does not lift the floor. An interior wall
  separates that tall room from the upper story unless an Open Space joins them.
- Ceiling heights and slope directions come from the drawing. Mapped flat
  attic footprints sit above the upper story. Without sufficient roof data,
  exterior roof shapes, valleys, eaves and overhangs are estimates. The
  floor assembly is typically one foot thick and can deepen over a garage.
- The thermal surface follows floor and rectangle conditioning flags. It
  omits common faces between conditioned volumes and follows the room
  below an Open Space. Opening sizes and positions follow the map where they
  fit. Window sill heights, some garage overhead doors, foundation details,
  paving and finishes are inferred.
- The summary uses Home Layout's own area and air-volume calculations. Model
  contact areas use the continuous polygons. Those can differ from rounded
  grid measurements. The viewer never writes measurements back to the audit.
  Confirm construction, insulation and air sealing in the field.

## Implementation and checks

The editor loads the viewer bundle on demand. A worker in `src/model3d`
builds geometry in feet and writes the GLBs. The Vite plugin in
`scripts/viewerDocument.ts` packages the same controller, fonts and Three.js
for the embedded and downloaded viewer. Snapshots and interactive viewing require WebGL 2.
Plans and downloads are available without WebGL. Generation runs locally.
`construction.ts` reads the audit records, `framing.ts` builds the members, and
`viewer/materials.js` holds the procedural finishes, so no texture files are loaded.

Run `npm test` for geometry and existing application tests. Run `npm run build`
and `npm run test:shell:build` for the two production entries and protected
editor sources. The integration check `node tests/runModel3dBrowser.mjs` uses
the same isolated Vite server on port 5193 and disposable Chromium profile
on port 9237 as the layout overview check. It creates synthetic jobs, draws
and edits a plan, checks the embedded export data, undoes an edit and returns
to the job. Use a disposable profile because the fixture resets test records.


## Drawing and placement

Choose a tool and set its options before drawing. Settings stay with the tool
on that floor during the editing session. Lock a tool to repeat placements. Otherwise it returns to Select after one placement. Choose **Done** or **Select** to
edit an existing object. Tap the area and height in the header for job
details. **Files & Export** holds Save, Load and Export PDF.

- **Line** snaps to grid vertices. Drag a point to check the distance, then
  release to place it. Tap the starting point to close a room. Leaving
  the tool discards unfinished points. Select a room and drag its corners
  to adjust it. Area and HVAC shares account for diagonal cuts and overlaps.
- **Pencil** records freehand marks in plan coordinates. Ink and previously
  saved open lines have no floor area or volume.
- **Stairs** reverse direction when tapped again while focused.
- **Attic Stairs** and **Attic Hatch** cut a mapped deck and ceiling.
  Mark the opening on the attic or on the floor below. Overlapping markers
  at the same elevation represent a single opening. Keep its footprint
  inside a continuous surface. The thermal view marks access across the
  envelope without changing floor area or insulation measurements.
- **Cellar door** requires an exterior rectangle edge with four feet of clearance.
  **Knee wall hatch** is a separate door choice. Existing Other labels
  remain readable.
- Irregular ceilings follow the outline with pitch defined along a bounding
  axis. Verify unusual roof intersections and cell-based overhang estimates
  against field measurements. Save copies of drawings with new entity types
  before opening them with older builds.

## Editing objects and assigning equipment

- The red trash button deletes the selected object. Undo restores it. Deleting a room also removes stairs or hatches that lose their only supporting outline.
- **Equipment** uses the original heater marker ID so saved maps still work. Select Equipment or Condenser and choose a zone or **+ New zone**, then press **OKAY**. The optional label and its color are independent of the assignment. Legacy label text is preserved without guessing its zone.
- In **Zones**, choose a zone and tap markers under **Map equipment** to assign, move, or unassign them. Save to apply. A marker can belong to one zone. Assigning a marker does not create a mechanical system or change loads. Linked layouts use the job's zones. Standalone layouts keep their zones in the map file.
- Window placement and movement follow touching, collinear rectangle edges. Tapping near an existing window selects it. Gaps, corners and interior shared walls still limit placement.
- The stair and hatch preview shows whether the entire footprint fits one outline. Regular stairs cut through a matching deck directly above them. Without a matching floor they remain illustrative.
