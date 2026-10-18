import * as s from "./schema.ts";

export const provenanceSchema = s.object({
  source: s.choice(["manual", "measured", "map_geometry", "calculated", "imported", "modeling_assumption"]),
  recordedAt: s.timestamp,
  reference: s.nullable(s.text),
});
export type Provenance = s.Infer<typeof provenanceSchema>;

export function field<T>(value: s.Schema<T>) {
  return s.union(
    s.object({ state: s.literal("unanswered") }),
    s.object({ state: s.literal("answered"), value, provenance: s.nullable(provenanceSchema) }),
    s.object({ state: s.literal("unknown"), reason: s.text }),
    s.object({ state: s.literal("not_observed"), reason: s.text }),
    s.object({ state: s.literal("not_applicable"), reason: s.text }),
  );
}

export type Field<T> =
  | { state: "unanswered" }
  | { state: "answered"; value: T; provenance: Provenance | null }
  | { state: "unknown" | "not_observed" | "not_applicable"; reason: string };

export function answered<T>(value: T, provenance: Provenance | null = null): Field<T> {
  return { state: "answered", value, provenance };
}

export function valueOf<T>(field: Field<T>): T | undefined {
  return field.state === "answered" ? field.value : undefined;
}

export function measurement<const U extends readonly [string, ...string[]]>(units: U) {
  const unit = s.choice(units);
  return s.union(
    s.object({ kind: s.literal("exact"), value: s.number, unit }),
    s.object({ kind: s.literal("estimate"), value: s.number, unit }),
    s.refined(
      s.object({ kind: s.literal("range"), lower: s.number, upper: s.number, unit }),
      ({ lower, upper }) => lower <= upper, "Range lower bound exceeds upper bound",
    ),
  );
}

export const length = measurement(["ft", "in"]);
export const area = measurement(["sq_ft"]);
export const volume = measurement(["cu_ft"]);
export const capacity = measurement(["btu_per_hour", "tons"]);
export const temperature = measurement(["deg_f", "deg_c"]);
export const airflow = measurement(["cfm"]);
export const ratio = measurement(["ratio"]);
export const percent = measurement(["percent"]);
export type Measurement = {
  kind: "exact" | "estimate"; value: number; unit: string;
} | { kind: "range"; lower: number; upper: number; unit: string };

export const textField = field(s.text);
export const numberField = field(s.number);
export const booleanField = field(s.boolean);
