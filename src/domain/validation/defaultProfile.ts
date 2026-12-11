import { valueOf, type Field } from "../audit/fields.ts";
import type { AuditJob } from "../audit/model.ts";
import { checkPercentages } from "./validateAudit.ts";
import { collectObservations, type Applicability, type AuditModule } from "./applicability.ts";
import type { CompletionProfile, RequirementUnit, ResponsePolicy } from "./completion.ts";
import { effectiveFoundation } from "../../measurements/BuildingBridge.ts";
import { usableBuildingValue } from "../../measurements/BuildingMeasurements.ts";
import type { MapMeasurements } from "../../measurements/model.ts";

export const DEFAULT_PROFILE_ID = "default-energy-audit";
export const DEFAULT_PROFILE_VERSION = 1;
export const DEFAULT_PROFILE_LABEL = "Default audit requirements";

// Baseline requirements used whenever no audit template is assigned. Only essential
// observations are listed; supplemental, optional and individual safety items are not.
const observationPolicies: Readonly<Record<string, ResponsePolicy>> = {
  "/property/addressLine1": "definitive", "/property/city": "definitive",
  "/property/state": "definitive", "/property/postalCode": "definitive",
  "/auditMetadata/auditor": "definitive", "/auditMetadata/auditDate": "definitive",
  "/household/occupants": "observation", "/household/bedrooms": "observation",
  "/household/bathrooms": "observation",
  "/billAccess/availability": "observation",
  "/building/yearBuilt": "observation", "/building/homeType": "definitive",
  "/building/floorAboveUnconditioned": "observation",
  "/building/garagePresent": "observation", "/building/garageCapacity": "observation",
  "/building/recessedLighting/present": "observation", "/building/recessedLighting/count": "definitive",
  "/building/bathFans/present": "observation",
  "/building/solar/present": "observation", "/building/cooking/fuel": "observation",
};
const keyPolicies: Readonly<Record<string, ResponsePolicy>> = {
  "hvacSystems.*.type": "definitive", "hvacSystems.*.heating.fuel": "definitive",
  "waterHeaters.*.type": "definitive", "waterHeaters.*.fuel": "definitive",
};
// These can come from Home Layout, so a saved Layout value satisfies them without manual re-entry.
const layoutPolicies: Readonly<Record<string, { policy: ResponsePolicy; module: AuditModule }>> = {
  "/building/conditionedArea": { policy: "definitive", module: "building" },
  "/building/averageWallHeight": { policy: "definitive", module: "building" },
  "/building/orientation": { policy: "definitive", module: "building" },
  "/building/floorsAboveGrade": { policy: "definitive", module: "building" },
  "/building/includesBasement": { policy: "observation", module: "building" },
  "/building/floorAboveGarageArea": { policy: "definitive", module: "building" },
  "/building/cantileverArea": { policy: "definitive", module: "building" },
};

function responds(field: Field<unknown>, policy: ResponsePolicy) {
  if (field.state === "unknown" || field.state === "not_observed") return policy === "observation";
  if (field.state !== "answered") return false;
  return !(typeof field.value === "string" && !field.value.trim());
}

function layoutAvailable(map: MapMeasurements | null, path: string): boolean {
  if (!map) return false;
  if (path === "/building/conditionedArea") return map.conditionedArea.status === "valid";
  const key = path.replace("/building/", "") as keyof MapMeasurements["building"]["values"];
  const derived = map.building.values[key];
  return derived !== undefined && usableBuildingValue(derived);
}

export function createDefaultAuditProfile(map: MapMeasurements | null = null): CompletionProfile {
  return {
    id: DEFAULT_PROFILE_ID,
    version: DEFAULT_PROFILE_VERSION,
    requirement(observation) {
      // Conditional items count only once their controlling answer makes them applicable.
      if (observation.applicability !== "applicable" || observation.path in layoutPolicies) return null;
      return observationPolicies[observation.path] ?? keyPolicies[observation.key] ?? null;
    },
    units(job: Readonly<AuditJob>): readonly RequirementUnit[] {
      const units: RequirementUnit[] = [];
      const add = (module: AuditModule, path: string, label: string, satisfied: boolean,
        applicability: Applicability = "applicable", kind: RequirementUnit["kind"] = "observation") =>
        units.push({ key: `default:${path}`, module, path, entityId: null, label, applicability, satisfied, kind });
      const owner = job.customer.owners[0];
      add("job", "owner-0", "Enter the primary homeowner name.", owner !== undefined && responds(owner.name, "definitive"));
      const phone = job.customer.contacts.find(contact => valueOf(contact.kind) === "phone" && valueOf(contact.primary) === true);
      add("job", "phone-primary", "Enter the primary contact phone number.", phone !== undefined && responds(phone.value, "definitive"));

      const observations = new Map(collectObservations(job as AuditJob).map(item => [item.path, item]));
      for (const [path, { policy, module }] of Object.entries(layoutPolicies)) {
        const observation = observations.get(path);
        if (observation?.applicability !== "applicable") continue;
        add(module, path, policy === "observation"
          ? "Record this observation, mark it unknown, or build it in Home Layout."
          : "Enter this value or build it in Home Layout.",
        responds(observation.field, policy) || layoutAvailable(map, path));
      }

      const foundation = effectiveFoundation(job as AuditJob, map);
      const shares = [foundation.basement, foundation.crawlspace, foundation.slab, foundation.frame_floor, foundation.other];
      const accounted = checkPercentages(shares, false).total >= 100 || valueOf(job.building.foundation.complete) === true;
      add("building", "/building/foundation/complete", "Account for the full foundation distribution.", accounted);

      const scope = job.envelope.scope;
      for (const [family, label] of [["ceilings", "attic or ceiling"], ["walls", "wall"], ["windows", "window"],
        ["doors", "door"]] as const) {
        const scopeKey = family === "ceilings" ? "attics" : family;
        // Scope switches have no editor yet; only an explicit "out of scope" answer removes the requirement.
        if (valueOf(scope[scopeKey]) === false) continue;
        add("envelope", `/envelope/${family}`, `Record at least one ${label} assembly or opening.`,
          job.envelope[family].length > 0, "applicable", "record");
      }
      if (valueOf(job.equipmentScope.hvac) !== false) {
        add("hvac", "/hvacSystems", "Record at least one heating or cooling system.", job.hvacSystems.length > 0, "applicable", "record");
      }
      if (valueOf(job.equipmentScope.waterHeaters) !== false) {
        add("dhw", "/waterHeaters", "Record at least one water heater.", job.waterHeaters.length > 0, "applicable", "record");
      }
      add("layout", "/layout", "Save a Home Layout for this property.", map !== null, "applicable", "record");
      return units;
    },
  };
}

export const defaultAuditProfile = createDefaultAuditProfile();
