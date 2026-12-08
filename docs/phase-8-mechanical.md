# Phase 8: Heating, Cooling, Distribution and Water Heating

> Phase 11 replaced the Heating, Cooling and Distribution tabs with numbered HVAC
> Zones; equipment records and fields below are unchanged. See
> [Phase 11 HVAC zones](./phase-11-hvac-zones.md).

The mechanical workspace has four stationary icon tabs with compact overviews and
revision-safe modal editing. Equipment is not created from a map marker. All
observations remain in the job's canonical IndexedDB record; modal saves use the
same atomic audit/measurement-settings transaction as Envelope. A failed save
retains the open draft, and a repeated Save tap cannot create a second record.
Deleting linked boilers or duct assemblies is blocked until their associations
are explicitly removed.

An HVAC record represents one physical system. Its shared `identity` holds the
manufacturer, model, serial, year and age once; heating and cooling have distinct
load percentages, capacity and efficiency observations. One heat pump can appear
in both tabs by selecting Heating + Cooling, while separate furnace and AC records
may reference the same distribution ID. Water heaters can reference a boiler
without duplicating it. Existing equipment remains separate from a linked
`improvements` replacement plan. Schema 7 migrates version 6 records on read:
shared HVAC identity comes from the cooling identity for cooling-only records,
and from the heating identity otherwise. Historical nested identities remain
preserved for compatibility, but new editing uses the shared identity. Newly
introduced fields begin unanswered. No IndexedDB database upgrade is needed.

## Original PDF coverage

- Page 1: mechanical equipment location, heater/coil/DHW context; equipment
  dimensions, filter width and zone/Caz dimensions remain in the canonical
  model. Diagnostic CAZ work remains Phase 9.
- Page 2: water heater type, fuel, location, venting, age, EF, tank gallons;
  replacement type and heat-pump installation length/width are linked to a
  separate improvement. Equipment size and height clearance are recorded
  independently. PDF default EF values are **not** populated.
- Pages 3–4: repeatable heating/cooling system classifications, flow direction,
  heating fuel, load shares, input/output Btu/h, cooling tons/Btu/h, venting,
  efficiency standards and duct insulation/leakage/location observations.
  Supply/return location shares remain independent; measured CFM and pressure
  require an explicit leakage context (total versus outside). The paper form's
  approximate 30/15/6/3% leakage classes are cataloged but never defaulted.
  An uninsulated-attic-duct photo requirement is represented by the existing
  distribution evidence array, without photo synchronization.

## Source boundaries and deferred mappings

The [Snugg Pro HVAC schema](https://app.snuggpro.com/apidocs/swagger.json)
exposes equipment type, fuel, load percentage, heating/cooling capacities,
efficiencies, separate existing/improved fields and duct location/insulation/
leakage attributes. Its type enum includes furnace, boiler, electric resistance,
direct heaters, central/ductless and ground-source heat pumps, AC and evaporative
cooling; our more granular local labels are **not** claimed to be one-to-one
API codes. Snugg Pro's
[load allocation guidance](https://support.snuggpro.com/en/articles/8288129-heating-cooling-percent-of-load)
requires 100% heating allocation but permits partial cooling; incomplete heating
is indicated, while allocations over 100% are rejected. Its
[duct location guidance](https://support.snuggpro.com/en/articles/8288092-duct-location)
distinguishes intentionally conditioned rooms from enclosed, indirectly
conditioned crawlspaces. We store that condition explicitly rather than
collapsing it into a location label.

Exact Snugg Pro equipment, water-heater, rating-unit and duct-location enum
mapping, split indoor/outdoor components, diagnostic test synchronization,
manufacturer normalization and proposed HVAC specifications require a later
integration design. The present source-aware catalogs do not assert unsupported
API equivalence. There are no live integrations, photo upload, OCR, automatic
sizing, energy savings, CAZ tests or recommendation decisions.

Layout references contain the current layout ID plus floor/object ID and marker
type. The editor offers Heater, Condenser and DHW markers with their level names;
manual location remains independent. Changed references are checked against the
current layout **inside the save transaction**; an unchanged historical marker
can remain attached if the map later changes, with a stale-marker warning in the
editor. The protected map editor and its schema have not been modified.
