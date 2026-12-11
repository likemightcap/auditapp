import type { AuditJob, HvacSystem, WaterHeater } from "../audit/model.ts";
import { valueOf, type Field } from "../audit/fields.ts";

export type Applicability = "applicable" | "inapplicable" | "undetermined";
export type AuditModule = "job" | "building" | "envelope" | "hvac" | "dhw" | "testing" | "utilities" | "layout";

export interface AuditObservation {
  key: string;
  path: string;
  module: AuditModule;
  entityId: string | null;
  field: Field<unknown>;
  applicability: Applicability;
}

export function when(value: boolean | undefined): Applicability {
  return value === undefined ? "undetermined" : value ? "applicable" : "inapplicable";
}

export function combine(...values: Applicability[]): Applicability {
  if (values.includes("inapplicable")) return "inapplicable";
  return values.includes("undetermined") ? "undetermined" : "applicable";
}

export function heatingApplies(system: HvacSystem): Applicability {
  const category = valueOf(system.category);
  return when(category === undefined ? undefined : category !== "cooling_only");
}

export function coolingApplies(system: HvacSystem): Applicability {
  const category = valueOf(system.category);
  return when(category === undefined ? undefined : category !== "heating_only");
}

export function tankApplies(heater: WaterHeater): Applicability {
  const observed = valueOf(heater.hasStorageTank);
  if (observed !== undefined) return when(observed);
  const type = valueOf(heater.type);
  if (type === "tankless") return "inapplicable";
  if (type === "tank" || type === "heat_pump" || type === "indirect") return "applicable";
  return "undetermined";
}

function combustion(fuel: string | undefined): Applicability {
  return when(fuel === undefined ? undefined : !["electricity", "none"].includes(fuel));
}

export function collectObservations(job: AuditJob): AuditObservation[] {
  const result: AuditObservation[] = [];
  const walk = (
    value: unknown, key: string, path: string, module: AuditModule,
    applicability: Applicability = "applicable", entityId: string | null = null,
    gate: (key: string) => Applicability = () => "applicable",
  ): void => {
    if (!value || typeof value !== "object") return;
    const active = combine(applicability, gate(key));
    if (Array.isArray(value)) {
      for (const item of value) {
        const id: string = item.id;
        walk(item, `${key}.*`, `${path}/${encodeURIComponent(id)}`, module, active, id, gate);
      }
      return;
    }
    if ("state" in value && ["unanswered", "answered", "unknown", "not_observed", "not_applicable"].includes(String(value.state))) {
      result.push({ key, path, module, entityId, field: value as Field<unknown>, applicability: active });
      return;
    }
    for (const [name, child] of Object.entries(value)) {
      walk(child, key ? `${key}.${name}` : name, `${path}/${name}`, module, active, entityId, gate);
    }
  };
  for (const key of ["customer", "property", "auditMetadata", "household", "billAccess", "concerns", "notes"] as const) {
    walk(job[key], key, `/${key}`, "job");
  }
  const buildingGate = (key: string): Applicability => {
    if (key === "building.floorAboveGarageArea") {
      const location = valueOf(job.building.floorAboveUnconditioned);
      return location === undefined ? when(valueOf(job.building.garagePresent)) : when(["garage", "both"].includes(location));
    }
    if (key === "building.cantileverArea") {
      const location = valueOf(job.building.floorAboveUnconditioned);
      return when(location === undefined ? undefined : ["cantilever", "both"].includes(location));
    }
    if (key === "building.recessedLighting.count") return when(valueOf(job.building.recessedLighting.present));
    if (key === "building.bathFans.count" || key === "building.bathFans.improperCount") return when(valueOf(job.building.bathFans.present));
    if (key === "building.garageCapacity" || key === "building.garageArea") return when(valueOf(job.building.garagePresent));
    if (key === "building.foundation.otherDescription") {
      const share = valueOf(job.building.foundation.other);
      return when(share === undefined ? undefined : share > 0);
    }
    if (key.startsWith("building.solar.") && key !== "building.solar.present") return when(valueOf(job.building.solar.present));
    if (key.startsWith("building.pool.") && key !== "building.pool.present") {
      return combine(when(valueOf(job.building.pool.present)), key === "building.pool.fuel"
        ? when(valueOf(job.building.pool.heated)) : "applicable");
    }
    if (key.startsWith("building.sharedWalls")) {
      const type = valueOf(job.building.homeType);
      return when(type === undefined ? undefined : ["attached", "duplex", "townhouse", "two_to_four_units"].includes(type));
    }
    if (key === "building.attachedType") return when(valueOf(job.building.homeType) === undefined ? undefined : valueOf(job.building.homeType) === "attached");
    return "applicable";
  };
  walk(job.building, "building", "/building", "building", "applicable", null, buildingGate);
  walk(job.envelope.scope, "envelope.scope", "/envelope/scope", "envelope");
  for (const key of ["atticCount", "finalAtticStorageArea", "attics", "ceilings", "entrances", "walls", "windows", "skylights", "doors", "floors"] as const) {
    const family = ["atticCount", "finalAtticStorageArea", "ceilings", "entrances"].includes(key) ? "attics" : key;
    const scope = job.envelope.scope[family as keyof typeof job.envelope.scope];
    walk(job.envelope[key], `envelope.${key}`, `/envelope/${key}`, "envelope", when(valueOf(scope)));
  }
  for (const foundation of job.envelope.foundations) {
    const type = valueOf(foundation.type);
    const share = type ? valueOf(job.building.foundation[type]) : undefined;
    walk(foundation, "envelope.foundations.*", `/envelope/foundations/${encodeURIComponent(foundation.id)}`,
      "envelope", when(share === undefined ? undefined : share > 0), foundation.id,
      (key) => key.endsWith(".crawlCondition") ? when(type === undefined ? undefined : type === "crawlspace") : "applicable");
  }
  walk(job.equipmentScope.hvac, "equipmentScope.hvac", "/equipmentScope/hvac", "hvac");
  walk(job.equipmentScope.waterHeaters, "equipmentScope.waterHeaters", "/equipmentScope/waterHeaters", "dhw");
  walk(job.loadGroups, "loadGroups", "/loadGroups", "hvac", when(valueOf(job.equipmentScope.hvac)));
  for (const system of job.hvacSystems) {
    walk(system, "hvacSystems.*", `/hvacSystems/${encodeURIComponent(system.id)}`, "hvac",
      when(valueOf(job.equipmentScope.hvac)), system.id, (key) => {
        let active: Applicability = "applicable";
        if (key.startsWith("hvacSystems.*.heating") || key.endsWith(".heatingLoadPercent")) active = heatingApplies(system);
        if (key.startsWith("hvacSystems.*.cooling") || key.endsWith(".coolingLoadPercent")) active = coolingApplies(system);
        if (key.endsWith(".venting") || key.endsWith(".condensing")) active = combine(active, combustion(valueOf(system.heating.fuel)));
        const type = valueOf(system.type);
        if (key.endsWith(".afue")) active = combine(active,
          when(type === undefined ? undefined : ["furnace", "furnace_ac", "furnace_heat_pump", "packaged_furnace_ac", "boiler"].includes(type)));
        if (key.endsWith(".hspf") || key.endsWith(".hspf2") || key.endsWith(".cop")) active = combine(active,
          when(type === undefined ? undefined : ["central_heat_pump", "ductless_heat_pump", "packaged_heat_pump", "geothermal", "furnace_heat_pump"].includes(type)));
        return active;
      });
  }
  for (const ducts of job.distributionSystems) {
    walk(ducts, "distributionSystems.*", `/distributionSystems/${encodeURIComponent(ducts.id)}`, "hvac",
      when(valueOf(job.equipmentScope.hvac)), ducts.id, (key) => {
        const method = valueOf(ducts.leakage.method);
        if (key.startsWith("distributionSystems.*.leakage.") && !key.endsWith(".method")) {
          return when(method === undefined ? undefined : key.endsWith(".assumption") ? method === "assumed" : method === "measured");
        }
        if (key.endsWith(".insulationRValue")) return when(valueOf(ducts.insulationType) === undefined
          ? undefined : valueOf(ducts.insulationType) === "measured_r");
        return "applicable";
      });
  }
  for (const heater of job.waterHeaters) {
    walk(heater, "waterHeaters.*", `/waterHeaters/${encodeURIComponent(heater.id)}`, "dhw",
      when(valueOf(job.equipmentScope.waterHeaters)), heater.id,
      (key) => key.endsWith(".tankCapacity") ? tankApplies(heater)
        : key.endsWith(".venting") ? combustion(valueOf(heater.fuel)) : "applicable");
  }
  walk(job.improvements, "improvements", "/improvements", "envelope");
  walk(job.testing.airLeakage, "testing.airLeakage", "/testing/airLeakage", "testing", "applicable", null,
    (key) => ["cfm50", "pressure", "ach50", "testMethod"].some((name) => key.endsWith(`.${name}`))
      ? when(valueOf(job.testing.airLeakage.performed)) : "applicable");
  walk(job.testing.ventilationPresent, "testing.ventilationPresent", "/testing/ventilationPresent", "testing");
  for (const ventilation of job.testing.ventilation) {
    walk(ventilation, "testing.ventilation.*", `/testing/ventilation/${encodeURIComponent(ventilation.id)}`, "testing",
      when(valueOf(job.testing.ventilationPresent)), ventilation.id, (key) => {
        if (key.endsWith(".cycleFrequency") || key.endsWith(".cycleDuration")) {
          const schedule = valueOf(ventilation.schedule);
          return when(schedule === undefined ? undefined : schedule === "intermittent");
        }
        const type = valueOf(ventilation.type);
        if (key.endsWith(".sensibleRecoveryEfficiency")) return when(type === undefined ? undefined : ["hrv", "erv"].includes(type));
        if (key.endsWith(".totalRecoveryEfficiency")) return when(type === undefined ? undefined : type === "erv");
        return "applicable";
      });
  }
  walk(job.testing.cazStatus, "testing.cazStatus", "/testing/cazStatus", "testing");
  const cazState = valueOf(job.testing.cazStatus);
  const cazGate = when(cazState === undefined ? undefined : cazState === "performed");
  walk(job.testing.livingSpaceCo, "testing.livingSpaceCo", "/testing/livingSpaceCo", "testing", cazGate);
  walk(job.testing.caz, "testing.caz", "/testing/caz", "testing", cazGate);
  walk(job.testing.safety, "testing.safety", "/testing/safety", "testing");
  for (const key of ["blowerTests", "pressures", "combustionTests", "ductTests", "screening", "combustionAppliances", "zoneAssessments"] as const) {
    walk(job.testing[key], `testing.${key}`, `/testing/${key}`, "testing");
  }
  walk(job.utilityScope, "utilityScope", "/utilityScope", "utilities");
  walk(job.thermostatScope, "thermostatScope", "/thermostatScope", "testing");
  for (const utility of job.utilities) {
    walk(utility, "utilities.*", `/utilities/${encodeURIComponent(utility.id)}`, "utilities", when(valueOf(job.utilityScope)), utility.id, (key) => {
      const mode = valueOf(utility.mode);
      const fuel = valueOf(utility.fuel);
      if (key.startsWith("utilities.*.periods")) return when(mode === undefined ? undefined : mode === "detailed");
      if (key.startsWith("utilities.*.simple")) {
        const active = when(mode === undefined ? undefined : mode === "simple");
        if (key.endsWith(".winterElectricHigh")) {
          const heatingSystems = job.hvacSystems.filter((system) => heatingApplies(system) !== "inapplicable");
          const heatingFuels = heatingSystems.flatMap((system) => [
            valueOf(system.heating.fuel),
            ...system.components.filter((component) => ["primary_heating", "backup_heating"].includes(valueOf(component.role) ?? ""))
              .map((component) => valueOf(component.fuel)),
          ]);
          const electricHeating = heatingFuels.includes("electricity") ? true
            : valueOf(job.equipmentScope.hvac) === false ? false
              : heatingFuels.length === 0 || heatingFuels.includes(undefined) ? undefined : false;
          return combine(active, when(fuel === undefined ? undefined : fuel === "electricity"), when(electricHeating));
        }
        if (key.endsWith("ElectricHigh") || key.endsWith(".electricLow")) return combine(active, when(fuel === undefined ? undefined : fuel === "electricity"));
        if (key.endsWith("GasHigh") || key.endsWith(".gasLow")) return combine(active, when(fuel === undefined ? undefined : fuel === "natural_gas"));
        return active;
      }
      return "applicable";
    });
  }
  for (const thermostat of job.thermostats) {
    walk(thermostat, "thermostats.*", `/thermostats/${encodeURIComponent(thermostat.id)}`, "testing", when(valueOf(job.thermostatScope)), thermostat.id,
      (key) => key.startsWith("thermostats.*.schedules") ? when(valueOf(thermostat.advancedSchedule)) : "applicable");
  }
  walk(job.unresolvedObservations, "unresolvedObservations", "/unresolvedObservations", "job");
  return result;
}
