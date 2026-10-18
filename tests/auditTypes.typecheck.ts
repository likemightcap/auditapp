import { createAuditJob } from "../src/domain/audit/model.ts";
import { answered } from "../src/domain/audit/fields.ts";
import type { Field } from "../src/domain/audit/fields.ts";

export function checkAuditTypes(): void {
  const job = createAuditJob();
  job.household.occupants = answered(0);
  job.household.hoa = answered(false);
  job.building.homeType = answered("detached");
  // @ts-expect-error An unknown field is not an answered field with a null value.
  const unknown: Field<number> = { state: "unknown", value: null };
  void unknown;
  // @ts-expect-error Canonical option codes are not arbitrary external enum strings.
  job.building.homeType = answered("Snugg Pro API Value");
  // @ts-expect-error Booleans and numeric observations remain distinct.
  job.household.occupants = answered(false);
  // @ts-expect-error Measurement units must match the quantity.
  job.building.houseLength = answered({ kind: "exact", value: 20, unit: "kw" });
}
