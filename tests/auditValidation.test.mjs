import assert from "node:assert/strict";
import { test } from "node:test";
import {
  createAuditJob, hvacSchema, waterHeaterSchema, distributionSchema, loadGroupSchema,
  ventilationSchema, blowerTestSchema, combustionTestSchema, foundationSchema, utilitySchema, windowSchema, thermostatSchema,
} from "../src/domain/audit/model.ts";
import { answered } from "../src/domain/audit/fields.ts";
import { collectObservations, heatingApplies, coolingApplies, tankApplies } from "../src/domain/validation/applicability.ts";
import { checkPercentages, validateAudit } from "../src/domain/validation/validateAudit.ts";
import { evaluateCompletion } from "../src/domain/validation/completion.ts";

const exact = (value, unit) => answered({ kind: "exact", value, unit });
const unknown = { state: "unknown", reason: "Unavailable" };
const profile = (keys, policy = "observation") => ({
  id: "test-profile", version: 1,
  requirement: (observation) => keys.includes(observation.key) ? policy : null,
});
const issues = (job, rule) => validateAudit(job).filter(({ ruleId }) => ruleId === rule);
const observation = (job, key) => collectObservations(job).find((field) => field.key === key);

test("foundation thresholds: 100 passes, 99/101 fail, decimal shares have defined precision", () => {
  for (const [values, valid] of [
    [[50, 50], true], [[50, 49], false], [[50, 51], false],
    [[33.33, 33.33, 33.34], true], [[-1, 101], false], [[100, 0], true],
  ]) assert.equal(checkPercentages(values.map((v) => answered(v)), true).valid, valid);
  assert.equal(checkPercentages([answered(50), unknown], true).valid, false);
  assert.equal(checkPercentages([answered(50), unknown], false).valid, true);
  assert.equal(checkPercentages([], true).valid, false);
  const job = createAuditJob();
  job.building.foundation.complete = answered(true);
  for (const key of ["basement", "crawlspace", "slab", "frame_floor", "other"]) job.building.foundation[key] = answered(0);
  job.building.foundation.slab = answered(100);
  assert.equal(issues(job, "foundation_total").length, 0);
  job.building.foundation.slab = answered(99);
  assert.equal(issues(job, "foundation_total").length, 1);
});

test("solar No hides details, preserves them, and excludes them from completion", () => {
  const job = createAuditJob();
  job.building.solar.present = answered(false);
  job.building.solar.panelCount = answered(-3);
  const before = structuredClone(job);
  const result = evaluateCompletion(job, profile(["building.solar.present", "building.solar.panelCount"]));
  assert.equal(result.modules.building.applicableRequired, 1);
  assert.equal(result.modules.building.satisfied, 1);
  assert.equal(result.modules.building.status, "complete");
  assert.equal(issues(job, "negative_number").length, 0);
  assert.deepEqual(job, before);
  job.building.solar.present = answered(true);
  assert.equal(issues(job, "negative_number").length, 1);
});

test("undetermined applicability does not fabricate 100% completion", () => {
  const result = evaluateCompletion(createAuditJob(), profile(["building.solar.panelCount"]));
  assert.equal(result.modules.building.percentage, null);
  assert.equal(result.modules.building.undeterminedRequired, 1);
  assert.equal(result.modules.building.status, "needs_attention");
});

test("zero, false, unknown and not observed satisfy observation policy but unanswered/N-A do not", () => {
  for (const value of [answered(0), unknown, { state: "not_observed", reason: "Not accessed" }]) {
    const job = createAuditJob();
    job.household.occupants = value;
    assert.equal(evaluateCompletion(job, profile(["household.occupants"])).overall.satisfied, 1);
  }
  const job = createAuditJob();
  job.household.hoa = answered(false);
  assert.equal(evaluateCompletion(job, profile(["household.hoa"])).overall.satisfied, 1);
  job.household.hoa = { state: "not_applicable", reason: "" };
  assert.equal(evaluateCompletion(job, profile(["household.hoa"])).overall.satisfied, 0);
  job.household.occupants = unknown;
  assert.equal(evaluateCompletion(job, profile(["household.occupants"], "definitive")).overall.satisfied, 0);
});

test("exact requirements reject ranges/estimates without inventing measurements", () => {
  const job = createAuditJob();
  job.building.houseLength = answered({ kind: "range", lower: 20, upper: 25, unit: "ft" });
  assert.equal(evaluateCompletion(job, profile(["building.houseLength"], "exact")).overall.satisfied, 0);
  assert.equal(evaluateCompletion(job, profile(["building.houseLength"])).overall.satisfied, 1);
  job.building.houseLength = exact(0, "ft");
  assert.equal(evaluateCompletion(job, profile(["building.houseLength"], "exact")).overall.satisfied, 1);
});

test("completion aggregates requirements rather than averaging section percentages", () => {
  const job = createAuditJob();
  job.household.hoa = answered(false);
  const result = evaluateCompletion(job, profile(["household.hoa", "building.yearBuilt", "building.houseLength", "building.houseWidth"]));
  assert.equal(result.overall.percentage, 25);
  assert.equal(result.modules.job.percentage, 100);
  assert.equal(result.modules.building.percentage, 0);
  assert.equal(result.modules.layout.percentage, 100);
  assert.equal(result.modules.layout.applicableRequired, 0);
  assert.throws(() => evaluateCompletion(job, { id: "", version: 1, requirement: () => null }), /profile/);
});

test("heating-only/cooling-only and efficiency relevance use category and type", () => {
  const system = hvacSchema.create();
  assert.equal(heatingApplies(system), "undetermined");
  system.category = answered("cooling_only");
  assert.equal(heatingApplies(system), "inapplicable");
  assert.equal(coolingApplies(system), "applicable");
  const job = createAuditJob();
  job.equipmentScope.hvac = answered(true);
  job.hvacSystems.push(system);
  assert.equal(observation(job, "hvacSystems.*.heating.afue").applicability, "inapplicable");
  system.category = answered("heating_only");
  system.type = answered("furnace");
  system.heating.fuel = answered("electricity");
  assert.equal(observation(job, "hvacSystems.*.heating.venting").applicability, "inapplicable");
  assert.equal(observation(job, "hvacSystems.*.heating.hspf").applicability, "inapplicable");
  assert.equal(issues(job, "equipment_category").length, 0);
  system.type = answered("central_ac");
  assert.equal(issues(job, "equipment_category").length, 1);
});

test("tankless without storage excludes tank gallons; explicit storage can require them", () => {
  const heater = waterHeaterSchema.create();
  heater.type = answered("tankless");
  assert.equal(tankApplies(heater), "inapplicable");
  const job = createAuditJob();
  job.equipmentScope.waterHeaters = answered(true);
  job.waterHeaters.push(heater);
  assert.equal(evaluateCompletion(job, profile(["waterHeaters.*.tankCapacity"])).overall.applicableRequired, 0);
  heater.hasStorageTank = answered(true);
  assert.equal(tankApplies(heater), "applicable");
  assert.equal(evaluateCompletion(job, profile(["waterHeaters.*.tankCapacity"])).overall.applicableRequired, 1);
});

test("crawlspace absent versus present inaccessible remain distinct and hidden data is preserved", () => {
  const job = createAuditJob();
  const foundation = foundationSchema.create();
  foundation.type = answered("crawlspace");
  foundation.access = { state: "not_observed", reason: "Blocked entrance" };
  job.envelope.foundations.push(foundation);
  job.building.foundation.crawlspace = answered(0);
  assert.equal(observation(job, "envelope.foundations.*.access").applicability, "inapplicable");
  job.building.foundation.crawlspace = answered(50);
  assert.equal(observation(job, "envelope.foundations.*.access").applicability, "applicable");
  assert.equal(foundation.access.state, "not_observed");
});

test("shared-wall side percentages are independent, not a four-side total", () => {
  const job = createAuditJob();
  job.building.homeType = answered("townhouse");
  job.building.sharedWalls.left = answered(100);
  job.building.sharedWalls.right = answered(100);
  assert.equal(validateAudit(job).filter(({ severity }) => severity === "error").length, 0);
  job.building.homeType = answered("detached");
  assert.equal(observation(job, "building.sharedWalls.left").applicability, "inapplicable");
});

test("load groups count each system once; heating/cooling allocations are independent", () => {
  const job = createAuditJob();
  job.equipmentScope.hvac = answered(true);
  const group = loadGroupSchema.create();
  group.heatingSystemsComplete = answered(true);
  group.coolingSystemsComplete = answered(true);
  job.loadGroups.push(group);
  for (const share of [60, 40]) {
    const system = hvacSchema.create();
    system.category = answered("heating_cooling");
    system.type = answered("furnace_heat_pump");
    system.loadGroupId = answered(group.id);
    system.heatingLoadPercent = answered(share);
    system.coolingLoadPercent = answered(share);
    job.hvacSystems.push(system);
  }
  assert.equal(issues(job, "heating_load_total").length, 0);
  assert.equal(issues(job, "cooling_load_total").length, 0);
  job.hvacSystems[1].coolingLoadPercent = answered(41);
  assert.equal(issues(job, "cooling_load_total").length, 1);
  assert.equal(issues(job, "heating_load_total").length, 0);
  job.hvacSystems[1].heatingLoadPercent = unknown;
  assert.equal(issues(job, "heating_load_total").length, 1);
});

test("custom ducts validate totals and measured leakage requires pressure/context", () => {
  const job = createAuditJob();
  job.equipmentScope.hvac = answered(true);
  const ducts = distributionSchema.create();
  ducts.locationsComplete = answered(true);
  ducts.locations = [50, 49].map((share) => ({
    id: crypto.randomUUID(), location: answered("attic"), conditioning: answered("unconditioned"), percent: answered(share),
  }));
  job.distributionSystems.push(ducts);
  assert.equal(issues(job, "duct_total").length, 1);
  ducts.locations[1].percent = answered(50);
  assert.equal(issues(job, "duct_total").length, 0);
  ducts.leakage.method = answered("assumed");
  assert.equal(observation(job, "distributionSystems.*.leakage.flow").applicability, "inapplicable");
  ducts.leakage.method = answered("measured");
  assert.equal(issues(job, "duct_test_context").length, 1);
  ducts.leakage.flow = exact(100, "cfm");
  ducts.leakage.pressure = exact(25, "pa");
  ducts.leakage.context = answered("total");
  assert.equal(issues(job, "duct_test_context").length, 0);
  ducts.leakage.pressure = exact(50, "pa");
  assert.equal(issues(job, "duct_test_pressure").length, 1);
});

test("ventilation conditional operation/recovery and infiltration supporting inputs", () => {
  const job = createAuditJob();
  job.testing.ventilationPresent = answered(true);
  const vent = ventilationSchema.create();
  vent.type = answered("exhaust");
  vent.schedule = answered("continuous");
  job.testing.ventilation.push(vent);
  assert.equal(observation(job, "testing.ventilation.*.cycleDuration").applicability, "inapplicable");
  assert.equal(observation(job, "testing.ventilation.*.sensibleRecoveryEfficiency").applicability, "inapplicable");
  job.testing.airLeakage.performed = answered(true);
  job.testing.airLeakage.ach50 = exact(5, "air_changes_per_hour");
  assert.equal(issues(job, "ach50_inputs").length, 1);
  job.testing.airLeakage.cfm50 = exact(500, "cfm");
  job.testing.airLeakage.pressure = exact(50, "pa");
  job.building.conditionedVolume = exact(6000, "cu_ft");
  assert.equal(issues(job, "ach50_inputs").length, 0);
});

test("utilities no-bills excludes details; unsupported simple fuels are explicit", () => {
  const job = createAuditJob();
  job.utilityScope = answered(true);
  const utility = utilitySchema.create();
  utility.mode = answered("no_bills");
  utility.fuel = answered("electricity");
  job.utilities.push(utility);
  assert.equal(observation(job, "utilities.*.simple.summerElectricHigh").applicability, "inapplicable");
  assert.equal(evaluateCompletion(job, profile(["utilities.*.simple.summerElectricHigh"])).overall.applicableRequired, 0);
  utility.mode = answered("simple");
  utility.fuel = answered("propane");
  assert.equal(issues(job, "unresolved_simple_fuel").length, 1);
  utility.mode = answered("detailed");
  assert.equal(issues(job, "missing_billing_periods").length, 1);
});

test("entity review destinations stay stable after reorder, and invalid values cannot be marked satisfied", () => {
  const job = createAuditJob();
  job.envelope.scope.windows = answered(true);
  const window = windowSchema.create();
  window.count = answered(-1);
  job.envelope.windows = [window, windowSchema.create()];
  const path = issues(job, "negative_number")[0].path;
  job.envelope.windows.reverse();
  assert.equal(issues(job, "negative_number")[0].path, path);
  assert.ok(path.includes(window.id));
  const result = evaluateCompletion(job, profile(["envelope.windows.*.count"]));
  assert.equal(result.modules.envelope.satisfied, 0);
  assert.equal(result.modules.envelope.status, "needs_attention");
});

test("empty known-present collections, dangling references and optional schedules have meaningful behavior", () => {
  const job = createAuditJob();
  job.equipmentScope.hvac = answered(true);
  assert.equal(issues(job, "missing_entity").length, 1);
  const system = hvacSchema.create();
  system.loadGroupId = answered("does-not-exist");
  job.hvacSystems.push(system);
  assert.equal(issues(job, "dangling_reference").length, 1);
  const thermostat = thermostatSchema.create();
  thermostat.advancedSchedule = answered(false);
  job.thermostatScope = answered(true);
  job.thermostats.push(thermostat);
  assert.equal(issues(job, "missing_entity").length, 0);
});

test("measured test mode rejects estimated flow and ungrouped loads cannot bypass allocation checks", () => {
  const job = createAuditJob();
  job.equipmentScope.hvac = answered(true);
  const system = hvacSchema.create();
  system.category = answered("heating_only");
  system.heatingLoadPercent = answered(100);
  job.hvacSystems.push(system);
  assert.equal(issues(job, "load_group_required").length, 1);
  const ducts = distributionSchema.create();
  ducts.leakage.method = answered("measured");
  ducts.leakage.flow = answered({ kind: "estimate", value: 100, unit: "cfm" });
  ducts.leakage.pressure = exact(25, "pa");
  ducts.leakage.context = answered("to_outside");
  job.distributionSystems.push(ducts);
  assert.equal(issues(job, "duct_test_context").length, 1);
});

test("simple winter electric bills depend on observed electric heating, not every electric account", () => {
  const job = createAuditJob();
  job.utilityScope = answered(true);
  job.equipmentScope.hvac = answered(true);
  const utility = utilitySchema.create();
  utility.fuel = answered("electricity");
  utility.mode = answered("simple");
  job.utilities.push(utility);
  const system = hvacSchema.create();
  system.category = answered("heating_only");
  system.heating.fuel = answered("natural_gas");
  job.hvacSystems.push(system);
  assert.equal(observation(job, "utilities.*.simple.winterElectricHigh").applicability, "inapplicable");
  assert.equal(observation(job, "utilities.*.simple.summerElectricHigh").applicability, "applicable");
  system.heating.fuel = answered("electricity");
  assert.equal(observation(job, "utilities.*.simple.winterElectricHigh").applicability, "applicable");
});

test("contradictory intermittent ventilation timing is reported", () => {
  const job = createAuditJob();
  job.testing.ventilationPresent = answered(true);
  const ventilation = ventilationSchema.create();
  ventilation.schedule = answered("intermittent");
  ventilation.cycleFrequency = exact(1, "hours");
  ventilation.cycleDuration = exact(2, "hours");
  job.testing.ventilation.push(ventilation);
  assert.equal(issues(job, "ventilation_cycle").length, 1);
});

test('pressures measured against a reference may be negative; airflow and other readings may not', () => {
  const job = createAuditJob()
  const test = blowerTestSchema.create(); test.pressure = answered({ kind: 'exact', value: -50, unit: 'pa' }); test.baseline = answered({ kind: 'exact', value: -1.5, unit: 'pa' })
  const combustion = combustionTestSchema.create(); combustion.draft = answered({ kind: 'exact', value: -2.5, unit: 'pa' })
  job.testing.blowerTests.push(test); job.testing.combustionTests.push(combustion)
  assert.equal(issues(job, 'negative_measurement').length, 0)
  test.airflow = answered({ kind: 'exact', value: -900, unit: 'cfm' })
  combustion.measuredCo = answered({ kind: 'exact', value: -1, unit: 'ppm' })
  assert.deepEqual(issues(job, 'negative_measurement').map(item => item.path.split('/').at(-1)).sort(), ['airflow', 'measuredCo'])
})
