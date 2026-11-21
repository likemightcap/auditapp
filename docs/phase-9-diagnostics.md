# Phase 9: Diagnostics & Safety

Diagnostics & Safety replaces the fifth workflow step without changing the `testing`
route. Health & Safety is the default on new workspaces; subsection selection is
remembered per audit for reload and Return to Job. The shared Phase 8B shell, photo
placeholders, notes, navigation, and map drawing tools are unchanged.

| Workspace | Records and associations |
| --- | --- |
| Health & Safety | Eight categories and 43 concern choices. Selected concerns reveal independently autosaved comments and optional source, location, follow-up, and related-record controls. Clearing a choice hides but retains its details. “No Concerns Observed” is explicit, not an inference from no selections; “Not Inspected” is separate. Alarm presence, apparent deficiency, and observed operation remain separate. Radon mitigation presence does not establish radon levels. |
| Blower Door | Repeatable initial, post-work, and additional tests: status, date, method, actual pressure and flow, baseline, fan configuration, independently estimated CFM50 with documented source, enclosure area/volume, proposed target, and notes. Separate repeatable signed pressure observations capture location, reference, and conditions. |
| Combustion & CAZ | Ambient CO and fuel screening, stable zones, linked HVAC/DHW equipment, additional zone appliances, natural and configured pressures, baseline, explicitly dimensioned length/width/height, and appliance tests. Configuration controls relevant fields such as draft and spillage. Flue/oven CO as measured and air-free CO are stored separately, as are oxygen, temperature and instrument-reported efficiency. |
| Duct Testing | Repeatable tests linked to HVAC Distribution. Actual pressure, total leakage, leakage to outside, visual observations, and separately documented normalized readings. Reads prior HVAC duct observations directly instead of copying them. |
| Ventilation | Repeatable bath, kitchen, laundry, whole-house exhaust/supply, HRV, ERV, and other equipment. Rated and measured airflow, location, observed operation, termination, schedule, power and relevant recovery fields. References bedrooms, conditioned area, blower door records and existing safety observations. |

## Concern catalog and safety dispositions

The [canonical catalog](../src/domain/audit/safetyCatalog.ts) lists all 43 choices with
stable IDs: Moisture & Water (7), Structure & Building Condition (5), Hazardous
Materials (5), Electrical (5), Combustion & Mechanical (7), Ventilation & Indoor
Air Quality (4), Pests & Sanitation (5), and General Safety & Access (5).
These are Home Audit classifications, not an inspection mandate. A suspect
condition (for example, mold-like growth or vermiculite) is not automatically
confirmed. Occupant reports and observed or documented findings remain distinguishable.
Comments do not duplicate existing records: a concern can reference the existing
Building cooking-fuel observation, an Envelope assembly, HVAC/DHW equipment, or a
ventilation record. Screening and appliance tests can link to an existing concern.

Manual dispositions are Documented Concern, Follow-up / Further Evaluation Needed,
Immediate Safety Concern, and Testing Deferred / Stopped. Suspected/detected fuel
leaks or an explicitly identified immediate hazard show stop-testing messaging.
Emergency response takes priority over data entry; no fields must be completed before
responding. Tests separately record Performed, Not Performed, Not Applicable, Deferred
for Safety, or Unable to Complete. Deferral/inability requires a reason, not a fake
reading. A disposition, an unperformed test, and audit completion are distinct.
No numerical safety trigger, test pass/fail, work authorization, or template
requirement is inferred.

## Calculations and limits

- A positive measured airflow at an explicitly recorded **+50 or -50 Pa** is shown
  as measured CFM50. Other pressures retain their actual readings. Independently
  estimated CFM50 requires a documented reference; the app does not extrapolate.
- **ACH50 = CFM50 × 60 ÷ test enclosure volume (cu ft)**. A positive, exact volume
  is required. The result is calculated, not measured, and is identified alongside
  the measured or estimated CFM50 basis. Only display precision is rounded.
- Home Layout area and volume are suggested only from usable existing measurements
  and must be explicitly accepted for the actual tested enclosure. The record stores
  the adopted value and Layout source revision. Manual entry overrides it; differing
  Layout volume is a nonblocking notice. No geometry is recalculated here.
- No pressure-diagnostic interpretation, air-free CO conversion, combustion
  efficiency calculation, ASHRAE 62.2 compliance determination or leakage assumption
  is implemented. The available definitions and context are not sufficient to apply
  one universal procedure across equipment, standards, programs and jurisdictions.

## Original audit-form reconciliation

The [scanned audit form](../design-references/audit-form.pdf), local reference copy,
and [Phase 1A field dispositions](./phase-1a-foundation.md#unresolved-decisions-and-stop-boundary)
were reviewed. The separate Phase 0 checklist was not found in the repository or
available history; this reconciliation does not claim to replace it.

| Paper-form item | Disposition |
| --- | --- |
| Bath fans need venting; dryer vent needs replacement | Ventilation concern choices and equipment termination notes. Legacy concern IDs retained. |
| Unvented gas fireplace or appliance | Existing concern ID retained; an appliance can be recorded in a CAZ with its own configuration. |
| Cooking fuel/leak and equipment notes | The existing Building observation and HVAC/DHW records remain canonical; Diagnostics can reference them. |
| CAZ/Ductwork; filter width and physical duct descriptions | Existing HVAC/DHW and Distribution observations remain in place. Diagnostic tests add separate test conditions and readings. |
| Total CAZ Dimension | Optional verbatim text; meaning and units remain unresolved. Independently specified dimensions are not substituted into this paper field. |
| First Runoff | Unresolved in the Phase 1A inventory; not assigned a new meaning in Phase 9. |
| Expanded pressure, blower, screening, alarm and airflow observations | Phase 9 technical data collection; not represented as literal paper-form fields where no corresponding labeled field was verified. |

## Source basis and future mapping

- [BPI standards](https://bpi.org/resources/standards/),
  [ANSI/BPI-1100-T-2023](https://www.bpi.org/__cms/docs/ANSI-BPI-1100-T-2023_Home_Energy_Auditing_Standard_2023-06-06.pdf)
  and [ANSI/BPI-1200-S-2017](https://bpi.org/__cms/docs/ANSI%20BPI-1200-S-2017%20Standard%20Practice%20for%20Basic%20Analysis%20of%20Buildings.pdf):
  published references for assessment and diagnostic concepts, not software rules.
- [DOE WPN 22-7](https://www.energy.gov/cmei/scep/wap/articles/weatherization-program-notice-22-7-weatherization-health-and-safety)
  (December 2021) and [Table of Issues](https://www.energy.gov/sites/default/files/2022-06/wpn-22-7-table-of-issues_0622.pdf):
  concern classifications, not universal DOE program requirements.
  [PNNL pre-retrofit assessment](https://basc.pnnl.gov/information/pre-retrofit-assessment-existing-hvac-systems)
  supports retaining existing equipment, duct, and ventilation associations.
  [CPSC CO guidance](https://www.cpsc.gov/Safety-Education/Safety-Education-Centers/Carbon-Monoxide-Information-Center/Carbon-Monoxide-Questions-and-Answers)
  and [PHMSA leak guidance](https://www.phmsa.dot.gov/safety-awareness/pipeline/pipeline-leak-recognition-and-what-do)
  are emergency-response references, not tests or action-level tables.
- [Snugg Pro API](https://app.snuggpro.com/apidocs/) and
  [Swagger 1.0.0](https://app.snuggpro.com/apidocs/swagger.json): `basedata` exposes
  blower readings/test-performed and mechanical ventilation inputs; `health`
  exposes a limited set of hazard fields; `caz`/`cazSystem` expose named zones,
  ambient CO, and linked appliance CO data. The published `/jobs/{jobId}/caz`
  lists GET, not a CAZ write operation. Exact writable types, record relationships,
  tested-vs-modeled flow, and current/improved semantics must be verified before
  implementation. HVAC duct leakage fields do not by themselves establish
  total-versus-outside equivalence.
- Snugg Pro support: [CAZ](https://support.snuggpro.com/en/articles/8179601-caz-combustion-appliance-zones),
  [Air Leakage & Ventilation](https://support.snuggpro.com/en/articles/8288219-air-leakage-ventilation),
  [Cannot Achieve 50 Pa](https://support.snuggpro.com/en/articles/10534616-can-t-get-blower-door-to-50pa).
  Repeatable local tests, independently estimated readings, safety details and
  dispositions, and equipment references must not be flattened without a verified
  selection and mapping policy. No provider requests, credentials, or sync exist.

These forms do not establish compliance or confer BPI certification. Template
completion remains unconfigured; evidence requirements, photo capture, and Phase 10
Review remain out of scope.

## Persistence and change inventory

- [Diagnostics workspace files](../src/audit-shell/diagnostics/): five workspaces,
  shared record list and near-fullscreen editor, measurement math, options and
  scoped styles.
- [Audit model](../src/domain/audit/model.ts), [catalog](../src/domain/audit/safetyCatalog.ts),
  [option catalogs](../src/domain/options/catalogs.ts) and
  [migration](../src/repositories/auditMigrations.ts): audit record v7 → v8; new empty
  collections and unanswered observations, with legacy IDs, observations and canonical
  ventilation values preserved. No IndexedDB store/database version change.
- [Audit shell](../src/audit-shell/AuditShell.tsx), [routes](../src/audit-shell/routes.ts),
  [workflow navigation](../src/audit-shell/WorkflowNavigation.tsx), and
  [preferences](../src/audit-shell/workspacePreference.ts): fifth-step name, route and
  subsection registration.
- [Shared editing session](../src/audit-shell/envelope/AtticSession.ts): diagnostics
  autosave, optimistic revisions, guarded conflict recovery preserving remote data
  from unrelated sections, and explicit discard. Competing diagnostics edits are
  not automatically merged. Repeatable modal changes are transactional; cancel
  does not commit them.
- [Diagnostic tests](../tests/diagnostics.test.mjs),
  [native browser runner](../tests/runDiagnosticsBrowser.mjs), and
  [tablet rollout runner](../tests/runDesignRolloutBrowser.mjs), plus updated existing
  shell/workflow and migration expectations.

Legacy singleton blower and ambient CO/CAZ fields are retained rather than
automatically turned into repeatable tests where status or test conditions are
missing. The UI does not infer that an unknown equipment fuel is combustible.
Diagnostic status and suitability remain auditor-entered.

## Verification

- 243 automated tests passed, including v7 migration, CFM50/ACH50 boundaries,
  separate duct readings, and diagnostic revision-conflict recovery.
- Both strict TypeScript checks, lint, both production builds, and the
  protected-map build check passed. Existing lint and bundle-size warnings remain.
- Native Chromium verified safety comment retention, map-derived test volume,
  deferral, separate diagnostic readings, modal cancellation, internal portrait
  scrolling, a short-height modal, and persistence after reload.
- The rollout passed 420 viewport/subsection checks across all four tablet
  dimensions and short heights, with rail states and 11 existing editor
  save/reload checks. Design System, Envelope, and Job/Layout browser suites passed.
