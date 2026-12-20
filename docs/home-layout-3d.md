# Home Layout in 3D

In a job, choose **Layout**. Draw a footprint or load a saved map, then choose
**3D Model** in the editor header. Choose **2D Layout** to resume editing.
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

## Interpretation

- The model stacks footprints in the editor's floor order. Overlaps within a
  floor favor the last drawn area. Rectangles, bump-outs and a single closed
  wall loop are supported. Open wall lines, text and utility symbols stay in
  the plans. Adjacent conditioned areas share an open interior.
- Ceiling heights and slope directions come from the drawing. Mapped flat
  attic footprints sit above the upper story. Without sufficient roof data,
  exterior roof shapes, valleys, eaves and overhangs are estimates. The
  illustrative floor assembly between stories is one foot thick.
- The thermal surface follows floor and rectangle conditioning flags. It
  omits common faces between conditioned volumes. Opening sizes and positions
  follow the map where they fit. Window sill heights, some garage overhead
  doors, foundation details, paving and finishes are inferred.
- The summary uses Home Layout's own area and air-volume calculations. Model
  contact areas use the continuous polygons. Those can differ from rounded
  grid measurements. The viewer never writes measurements back to the audit.
  Confirm construction, insulation and air sealing in the field.

## Implementation and checks

The editor loads the viewer bundle on demand. A worker in `src/model3d`
builds geometry in feet and writes the GLBs. The Vite plugin in
`scripts/viewerDocument.ts` packages the same controller, fonts and Three.js
for the embedded and downloaded viewer. Interactive viewing requires WebGL 2.
Plans and downloads are available without WebGL. Generation runs locally.

Run `npm test` for geometry and existing application tests. Run `npm run build`
and `npm run test:shell:build` for the two production entries and protected
editor sources. The integration check `node tests/runModel3dBrowser.mjs` uses
the same isolated Vite server on port 5193 and disposable Chromium profile
on port 9237 as the layout overview check. It creates synthetic jobs, draws
and edits a plan, checks the embedded export data, undoes an edit and returns
to the job. Use a disposable profile because the fixture resets test records.
