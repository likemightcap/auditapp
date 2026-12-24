import { parseAuditJob, type AuditJob } from "../audit/model.ts";
import { valueOf, type Field } from "../audit/fields.ts";
import { collectObservations, heatingApplies, coolingApplies, type AuditModule, type AuditObservation } from "./applicability.ts";

export interface AuditIssue {
  ruleId: string;
  severity: "error" | "warning" | "info";
  module: AuditModule;
  path: string;
  entityId: string | null;
  message: string;
}

export interface PercentageResult {
  total: number;
  complete: boolean;
  valid: boolean;
}

export function checkPercentages(values: readonly Field<number>[], complete: boolean): PercentageResult {
  const answeredValues = values.map(valueOf).filter((value) => value !== undefined);
  const allKnown = answeredValues.length === values.length;
  const inRange = answeredValues.every((value) => Number.isFinite(value) && value >= 0 && value <= 100);
  // Inputs may contain decimal shares. Compare totals at hundredth-percent precision.
  const total = Math.round(answeredValues.reduce((sum, value) => sum + value, 0) * 100) / 100;
  return {
    total, complete: complete && allKnown,
    valid: inRange && total <= 100 && (!complete || (allKnown && total === 100)),
  };
}

// Pressures measured against a reference can fall below it: a depressurized house reads -50 Pa.
const signedPressure = /^testing\.(blowerTests|pressures|zoneAssessments|combustionTests|ductTests)\.\*\.(pressure|baseline|naturalPressure|configuredPressure|draft)$/;

function scalar(field: Field<unknown>): number | undefined {
  const value = valueOf(field);
  if (typeof value === "number") return value;
  if (value && typeof value === "object" && "kind" in value && value.kind !== "range" &&
      "value" in value && typeof value.value === "number") return value.value;
  return undefined;
}

function exactMeasurement(field: Field<unknown>): boolean {
  const value = valueOf(field);
  return Boolean(value && typeof value === "object" && "kind" in value && value.kind === "exact");
}

export function validateAudit(input: AuditJob, observations?: readonly AuditObservation[]): AuditIssue[] {
  const job = parseAuditJob(input);
  const fields = observations ?? collectObservations(job);
  const issues: AuditIssue[] = [];
  const add = (ruleId: string, module: AuditModule, path: string, message: string,
    entityId: string | null = null, severity: AuditIssue["severity"] = "error") =>
    issues.push({ ruleId, module, path, message, entityId, severity });

  for (const observation of fields) {
    const { field, key, path, module, entityId, applicability } = observation;
    if (applicability === "inapplicable") {
      if (field.state === "answered") add("retained_inactive", module, path,
        "An observation is retained but excluded while this section is inapplicable.", entityId, "info");
      continue;
    }
    if (applicability === "undetermined") continue;
    if (field.state === "unknown" || field.state === "not_observed") {
      add("observation_uncertain", module, path, `Observation is ${field.state.replaceAll("_", " ")}.`, entityId, "info");
    }
    const value = valueOf(field);
    const numeric = scalar(field);
    if (numeric !== undefined && typeof value === "number") {
      if (numeric < 0) add("negative_number", module, path, "Value must not be negative.", entityId);
      if (/(Percent|sharedWalls\.(left|right|front|rear)|foundation\.(basement|crawlspace|slab|frame_floor|other)|locations\.\*\.percent)$/.test(key) && numeric > 100) {
        add("percent_range", module, path, "Percentage must be between 0 and 100.", entityId);
      }
      if (/(occupants|bedrooms|panelCount|atticCount|count|modelYear|installedYear|yearBuilt|majorRenovationYear|atticAirSealingYear)$/.test(key) &&
          !Number.isSafeInteger(numeric)) add("whole_number", module, path, "Enter a whole number.", entityId);
      if (key === "household.bathrooms" && !Number.isInteger(numeric * 2)) {
        add("bathroom_increment", module, path, "Use whole or half-bath increments.", entityId);
      }
      if (["building.yearBuilt", "building.solar.installedYear"].includes(key) &&
          (numeric < 1000 || numeric > new Date().getFullYear())) {
        add("building_year", module, path, `Enter a year from 1000 through ${new Date().getFullYear()}, or select Unknown.`, entityId);
      }
    }
    if (value && typeof value === "object" && "kind" in value && "unit" in value) {
      const bounds = "lower" in value && "upper" in value ? [value.lower, value.upper] : [numeric];
      if (!["deg_f", "deg_c", "usd"].includes(String(value.unit)) && !signedPressure.test(key) && bounds.some((bound) => typeof bound === "number" && bound < 0)) {
        add("negative_measurement", module, path, "Measurement must not be negative.", entityId);
      }
      if ((value.unit === "percent" || key.endsWith(".shgc")) &&
          bounds.some((bound) => typeof bound === "number" && bound > (key.endsWith(".shgc") ? 1 : 100))) {
        add("measurement_range", module, path, key.endsWith(".shgc") ? "SHGC must be between 0 and 1." : "Percentage must not exceed 100.", entityId);
      }
      if (key === "building.solar.pitch" && value.unit === "degrees" &&
          bounds.some(bound => typeof bound === "number" && bound > 90)) {
        add("solar_pitch", module, path, "Solar roof slope must be between 0 and 90 degrees.", entityId);
      }
    }
  }
  const foundation = job.building.foundation;
  const foundationShares = [foundation.basement, foundation.crawlspace, foundation.slab, foundation.frame_floor, foundation.other];
  if (!checkPercentages(foundationShares, valueOf(foundation.complete) === true).valid) {
    add("foundation_total", "building", "/building/foundation", "Known complete foundation shares must total 100%; no total may exceed 100%.");
  }
  function presence(present: Field<boolean>, entities: readonly unknown[], module: AuditModule, path: string): void {
    if (valueOf(present) === true && entities.length === 0) add("missing_entity", module, path, "Presence is confirmed but no record has been added.");
    if (valueOf(present) === false && entities.length > 0) add("inactive_entities", module, path,
      "Records are retained despite an absent selection; review the contradiction.", null, "warning");
  }
  presence(job.equipmentScope.hvac, job.hvacSystems, "hvac", "/hvacSystems");
  presence(job.equipmentScope.waterHeaters, job.waterHeaters, "dhw", "/waterHeaters");
  presence(job.testing.ventilationPresent, job.testing.ventilation, "testing", "/testing/ventilation");
  presence(job.utilityScope, job.utilities, "utilities", "/utilities");
  presence(job.thermostatScope, job.thermostats, "testing", "/thermostats");
  for (const key of ["attics", "walls", "windows", "skylights", "doors", "floors"] as const) {
    presence(job.envelope.scope[key], job.envelope[key], "envelope", `/envelope/${key}`);
  }
  function reference(id: string | undefined, validIds: readonly string[], module: AuditModule, path: string, entityId: string) {
    if (id !== undefined && !validIds.includes(id)) add("dangling_reference", module, path, "Referenced entity does not exist in this audit.", entityId);
  }
  if (valueOf(job.equipmentScope.hvac) === true) {
    const groups = job.loadGroups.map(({ id }) => id);
    const ducts = job.distributionSystems.map(({ id }) => id);
    for (const system of job.hvacSystems) {
      const base = `/hvacSystems/${encodeURIComponent(system.id)}`;
      reference(valueOf(system.loadGroupId), groups, "hvac", `${base}/loadGroupId`, system.id);
      if (valueOf(system.loadGroupId) === undefined &&
          ((heatingApplies(system) === "applicable" && system.heatingLoadPercent.state === "answered") ||
            (coolingApplies(system) === "applicable" && system.coolingLoadPercent.state === "answered"))) {
        add("load_group_required", "hvac", `${base}/loadGroupId`,
          "Assign load percentages to a served-load group before totals can be checked.", system.id);
      }
      for (const id of system.distributionIds) reference(id, ducts, "hvac", `${base}/distributionIds`, system.id);
      if (new Set(system.distributionIds).size !== system.distributionIds.length) {
        add("duplicate_reference", "hvac", `${base}/distributionIds`, "A distribution system must only be linked once.", system.id);
      }
      const category = valueOf(system.category);
      const type = valueOf(system.type);
      const heatingOnly = ["furnace", "boiler", "resistance", "space_heater", "hydronic", "wood_stove", "pellet_stove"];
      const coolingOnly = ["central_ac", "ductless_ac", "room_ac", "packaged_ac", "evaporative"];
      if (type && category && type !== "other" &&
          (heatingOnly.includes(type) ? category !== "heating_only" : coolingOnly.includes(type) ? category !== "cooling_only" : category !== "heating_cooling")) {
        add("equipment_category", "hvac", `${base}/category`, "Equipment type and heating/cooling category disagree.", system.id);
      }
    }
    for (const group of job.loadGroups) {
      const members = job.hvacSystems.filter((system) => valueOf(system.loadGroupId) === group.id);
      for (const mode of ["heating", "cooling"] as const) {
        const applies = mode === "heating" ? heatingApplies : coolingApplies;
        const active = members.filter((system) => applies(system) === "applicable");
        const complete = valueOf(mode === "heating" ? group.heatingSystemsComplete : group.coolingSystemsComplete) === true;
        const shares = active.map((system) => mode === "heating" ? system.heatingLoadPercent : system.coolingLoadPercent);
        const uncertain = members.some((system) => applies(system) === "undetermined");
        if (!checkPercentages(shares, complete).valid || (complete && uncertain)) {
          add(`${mode}_load_total`, "hvac", `/loadGroups/${encodeURIComponent(group.id)}`,
            `${mode} load shares in this group must not exceed 100% and must be known and total 100% when declared complete.`, group.id);
        }
      }
    }
    for (const ducts of job.distributionSystems) {
      const base = `/distributionSystems/${encodeURIComponent(ducts.id)}`;
      if (!checkPercentages(ducts.locations.map(({ percent }) => percent), valueOf(ducts.locationsComplete) === true).valid) {
        add("duct_total", "hvac", `${base}/locations`, "Complete duct distribution must total 100%.", ducts.id);
      }
      if (valueOf(ducts.leakage.method) === "measured") {
        if (!exactMeasurement(ducts.leakage.flow) || !exactMeasurement(ducts.leakage.pressure) ||
            ducts.leakage.context.state !== "answered") add("duct_test_context", "hvac", `${base}/leakage`,
          "Measured leakage needs exact flow, exact test pressure, and total-versus-outside context.", ducts.id);
        const pressure = scalar(ducts.leakage.pressure);
        if (pressure !== undefined && pressure !== 25) add("duct_test_pressure", "hvac", `${base}/leakage/pressure`,
          "This reading cannot be labeled CFM25 unless measured at 25 Pa.", ducts.id);
      }
    }
  }
  const air = job.testing.airLeakage;
  if (valueOf(air.performed) === true) {
    const pressure = scalar(air.pressure);
    if (air.cfm50.state === "answered" &&
        (pressure !== 50 || !exactMeasurement(air.pressure) || !exactMeasurement(air.cfm50))) {
      add("cfm50_pressure", "testing", "/testing/airLeakage/pressure", "Measured CFM50 requires exact flow and a measured test pressure of 50 Pa.");
    }
    if (air.ach50.state === "answered" &&
        (pressure !== 50 || scalar(job.building.conditionedVolume) === undefined ||
          (scalar(job.building.conditionedVolume) ?? 0) <= 0 || scalar(air.cfm50) === undefined)) {
      add("ach50_inputs", "testing", "/testing/airLeakage/ach50", "ACH50 requires CFM50, 50 Pa context, and positive conditioned volume.");
    }
  }
  if (valueOf(job.testing.ventilationPresent) === true) {
    for (const ventilation of job.testing.ventilation) {
      if (valueOf(ventilation.schedule) !== "intermittent") continue;
      const frequency = scalar(ventilation.cycleFrequency);
      const duration = scalar(ventilation.cycleDuration);
      if (frequency !== undefined && duration !== undefined && (frequency <= 0 || duration > frequency)) {
        add("ventilation_cycle", "testing", `/testing/ventilation/${encodeURIComponent(ventilation.id)}/cycleDuration`,
          "Cycle duration cannot exceed the positive cycle interval.", ventilation.id);
      }
    }
  }
  const atticIds = job.envelope.attics.map(({ id }) => id);
  const foundationIds = job.envelope.foundations.map(({ id }) => id);
  if (valueOf(job.envelope.scope.attics) === true) {
    for (const [family, entities] of [["ceilings", job.envelope.ceilings], ["entrances", job.envelope.entrances]] as const) {
      for (const entity of entities) reference(valueOf(entity.atticId), atticIds, "envelope",
        `/envelope/${family}/${encodeURIComponent(entity.id)}/atticId`, entity.id);
    }
  }
  if (valueOf(job.envelope.scope.floors) === true) {
    for (const floor of job.envelope.floors) reference(valueOf(floor.foundationId), foundationIds, "envelope",
      `/envelope/floors/${encodeURIComponent(floor.id)}/foundationId`, floor.id);
  }
  if (valueOf(job.thermostatScope) === true) {
    for (const thermostat of job.thermostats) {
      for (const id of thermostat.hvacSystemIds) reference(id, job.hvacSystems.map(({ id }) => id), "testing",
        `/thermostats/${encodeURIComponent(thermostat.id)}/hvacSystemIds`, thermostat.id);
    }
  }
  if (valueOf(job.testing.cazStatus) === "performed") {
    const equipmentIds = [...job.hvacSystems, ...job.waterHeaters].map(({ id }) => id);
    const assigned = new Set<string>();
    for (const zone of job.testing.caz) {
      for (const id of zone.equipmentIds) {
        const path = `/testing/caz/${encodeURIComponent(zone.id)}/equipmentIds`;
        reference(id, equipmentIds, "testing", path, zone.id);
        if (assigned.has(id)) add("duplicate_caz_assignment", "testing", path, "Equipment is linked to more than one CAZ assignment.", zone.id);
        assigned.add(id);
      }
    }
  }
  if (valueOf(job.utilityScope) === true) {
    for (const utility of job.utilities) {
      const base = `/utilities/${encodeURIComponent(utility.id)}`;
      if (valueOf(utility.mode) === "simple") {
        const fuel = valueOf(utility.fuel);
        if (fuel && !["electricity", "natural_gas"].includes(fuel)) add("unresolved_simple_fuel", "utilities", `${base}/simple`,
          "Simple-entry mapping for this fuel is unresolved; retain observations without inventing inputs.", utility.id, "warning");
        if (valueOf(utility.simple.budgetPlanPayments) === true) add("budget_plan_bills", "utilities", `${base}/simple`,
          "Equalized payment-plan amounts are not actual high/low consumption bills.", utility.id);
      }
      if (valueOf(utility.mode) === "detailed") {
        if (utility.periods.length === 0) add("missing_billing_periods", "utilities", `${base}/periods`, "Detailed entry needs billing or delivery periods.", utility.id);
        for (const period of utility.periods) {
          const start = valueOf(period.startDate);
          const end = valueOf(period.endDate);
          if (start && end && end < start) add("billing_dates", "utilities", `${base}/periods/${encodeURIComponent(period.id)}`,
            "Billing period ends before it starts.", period.id);
        }
      }
    }
  }
  if (job.layoutReference.state === "associated" && !job.layoutReference.snapshotId) {
    add("layout_reference", "layout", "/layoutReference", "An associated layout requires a snapshot reference.");
  }
  return issues;
}
