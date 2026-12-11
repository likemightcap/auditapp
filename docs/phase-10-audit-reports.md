# Phase 10: Local audit reports

Review generates a searchable Letter PDF in the browser using `pdf-lib`.
**Preview Report** opens the actual PDF in a large native document viewer.
**Save Report** generates a fresh version and downloads a sanitized, dated
filename. The browser controls the save location. The PDF can contain private
contact information, equipment identifiers, and safety observations; the
application does not email, publish, or transmit it.

## Coverage and presentation

The canonical root registry in [reportData.ts](../src/audit-shell/review/reportData.ts)
defines destinations. Typed observation objects retain explicit No, zero,
Unknown, Not observed, and Not applicable, with reasons when provided.
Validation applicability excludes retained inactive fields. Section and record
groups are omitted when they have no printable entries. A diagnostic record
that contains only its default initial/not-performed state is treated as an empty
record; the current model cannot distinguish that default from intentional
selection without another saved observation such as date, method, or reason.

| Destination | Canonical coverage |
| --- | --- |
| Property and audit overview | Property address; customer owners, contacts, billing name; audit metadata; program; concerns; bill access/provider answers; utility accounts and periods; unresolved source observations |
| Building and household | Building general, foundation, garage, pool, solar, current cooking information; household; effective Home Layout dimensions and conditioned area with manual overrides taking precedence |
| Envelope | Scope; attics, ceilings, insulation, entrances, walls, windows, skylights, doors, floors, foundations and nested assemblies; effective attic and knee-wall aggregate area |
| HVAC and DHW | Equipment scope, load groups, combined HVAC records and distinct heating/cooling fields, components, distribution, water heaters, thermostats and stored proposed improvements |
| Diagnostics and safety | Active concerns, dispositions and diagnostic records, category review states, ventilation, alarm/radon observations, and existing blower-door ACH50 calculation when its inputs support it |
| Notes | Canonical Job notes, each applicable authoritative record note in context, and shared subsection/floor notes from stable identifiers |
| Floorplans and photos | All saved floors in order; explicitly selected available local images with their assignment context |

Audit revisions, schema identifiers, integration and synchronization fields,
raw provenance references, link IDs, storage/lifecycle timestamps, and historical
Building cooking leak controls are not printed. Equipment and other typed
references resolve to saved record titles, not IDs. Duplicates are prevented by
canonical ownership, not matching similarly worded labels. Historical additional
contact information remains reportable if saved. Generic review-policy rule
acknowledgements, raw evidence references, and map-object associations are
workflow metadata rather than report findings. There is no canonical property
hero photo or company identity field in the current report source.

## Rendering, versions, and completion

- Report data, visual theme and layout, floor/photo composition, and Review
  actions are separate. The default theme uses navy headers, blue group titles,
  readable technical tables, page numbers, and selectable text. Long text wraps
  across pages. Helvetica covers common Latin accents, punctuation and units;
  unsupported Unicode is represented by an explicit code-point escape rather
  than silently dropped. Full multilingual font coverage is not yet available.
- Floorplans use the existing Light Theme / Hide Grid scene and one common
  frame per project. Report images are rasterized from styled SVG at a 2,400
  pixel long edge. This does not modify or read the interactive editor camera.
  Multi-floor pages use uniform scale and printable slots on landscape Letter.
- Existing saves are flushed before generation. The repository reads the audit,
  layout, measurement settings, and assignments/blobs in one IndexedDB
  transaction. The in-memory manifest identifies the artifact, source revisions,
  theme version, generation time, and selected assignments. Older downloads do
  not change. The last generated artifact is held in memory while Review is
  open; persistent per-job report history is not implemented.
- PDF generation fails visibly if a selected photo or saved floor cannot be
  embedded. Photos are opt-in and placed in an appendix with their saved
  associations. No source images or assignments are changed.
- Local completion uses the matching policy when assigned. Without an assigned
  policy, it requires explicit auditor acknowledgement and no hard validation
  errors. Audit schema v12 adds nullable completion date and basis; v11 jobs
  migrate without inventing historical completion dates. Later audit, layout,
  or measurement edits invalidate a recorded completion. No percentage or
  compliance statement is fabricated. No IndexedDB version change was needed.

## Deferred connections and templates

The submission action is unavailable. Eventual orchestration should persist an
immutable report artifact/version and independently guard each destination with
authorized company access and a verified external job link. Destination status
and retry keys must be independent; a remote failure must not undo completion.

- **ServiceTitan:** An authorized backend must verify the writable Job
  attachment API (a read endpoint is not evidence of an upload capability),
  upload the exact version using the tenant and Job ID, and persist the returned
  attachment ID with idempotent retry state. See the [API catalog](https://developer.servicetitan.io/docs/apis)
  and [developer guide](https://developer.servicetitan.io/docs/getting-started/welcome).
- **Snugg Pro:** Submit verified canonical mappings, not the report table.
  Preserve external collection IDs, existing/proposed distinction, provenance,
  and units; report unmapped or rejected values separately and avoid overwriting
  unrelated information. See the [API reference](https://app.snuggpro.com/apidocs/),
  [schema](https://app.snuggpro.com/apidocs/swagger.json), and [access guide](https://support.snuggpro.com/en/articles/8285282-api-access).
- **Company templates:** Version branding, allowed data presentation, and
  page components independently of the canonical extraction layer. Future
  company policy controls permissions and explicit homeowner-facing disclosures.
  There is no template editor, provider call, or credential flow in this phase.

## File inventory

- Review UI and styling: `AuditShell.tsx`, `ReviewWorkspace.tsx`, `ReportActions.tsx`, `review.css`.
- Normalization, theme, pagination and composition: `reportData.ts`, `reportPdf.ts`, `reportArtifact.ts`.
- Snapshot and completion storage: `AuditReportSource.ts`, `AuditRepository.ts`, `IndexedDbAuditRepository.ts`, `auditMigrations.ts`, `domain/audit/model.ts`.
- Tests: `reportGeneration.test.mjs`, `runReportBrowser.mjs`, `runReviewBrowser.mjs`.
- Documentation: `README.md` and this file.

Set `DESIGN_SCREENSHOTS` when running `node tests/runReportBrowser.mjs` with
the isolated Chrome harness to write a synthetic report and Review screenshot.

## Report redesign (dashboard layout)

The PDF is now a landscape Letter, block-style document rendered by `src/audit-shell/review/report/`:

- `kit.ts` (vector drawing: pills, icons, donuts, gauges, bars, clipped images), `flow.ts` (page chrome and 12-column grid with page splitting), `cards.ts`, `icons.ts`, `theme.ts` (one accent colour per section).
- `metrics.ts` derives the charted values (envelope mix, zone loads, equipment age/efficiency, ACH50, safety findings, utility series); `pages.ts` composes the cover, overview dashboard, section pages, floorplans, photo gallery, notes and a complete technical appendix.
- Inter is embedded from `reportFonts.ts` in the browser; without injected fonts (Node tests) the renderer falls back to Helvetica.
- The cover has a placeholder for a company logo and name; pass `logo` to `renderReport` once branding exists.
- Charts show only recorded values and make no pass/fail assertions beyond descriptive bands (ACH50 rating, equipment age).
