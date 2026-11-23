import { parseAuditJob, type AuditJob } from "../audit/model.ts";
import { collectObservations, combine, type Applicability, type AuditModule, type AuditObservation } from "./applicability.ts";
import { validateAudit, type AuditIssue } from "./validateAudit.ts";

export type ResponsePolicy = "observation" | "definitive" | "exact";
export interface CompletionProfile {
  id: string;
  version: number;
  requirement(observation: Readonly<AuditObservation>, job: Readonly<AuditJob>): ResponsePolicy | null;
  applies?(observation: Readonly<AuditObservation>, job: Readonly<AuditJob>): Applicability;
  units?(job: Readonly<AuditJob>): readonly RequirementUnit[];
  blocksValidation?(issue: Readonly<AuditIssue>): boolean;
}

export interface RequirementUnit {
  key: string;
  module: AuditModule;
  path: string;
  entityId: string | null;
  label: string;
  applicability: Applicability;
  satisfied: boolean;
  kind: "observation" | "record" | "evidence";
}

export function resolveCompletionProfile(job: AuditJob, profiles: readonly CompletionProfile[]) {
  const matches = profiles.filter(profile => profile.id === job.review.profileId && profile.version === job.review.profileVersion);
  if (matches.length > 1) throw new Error("Duplicate completion profile version.");
  return matches[0] ?? null;
}

export interface CompletionResult {
  status: "not_started" | "in_progress" | "complete" | "needs_attention";
  applicableRequired: number;
  satisfied: number;
  undeterminedRequired: number;
  percentage: number | null;
}

export const AUDIT_MODULES: readonly AuditModule[] = ["job", "building", "envelope", "hvac", "dhw", "testing", "utilities", "layout"];

function satisfies(observation: AuditObservation, policy: ResponsePolicy): boolean {
  const field = observation.field;
  if (field.state === "unknown" || field.state === "not_observed") return policy === "observation";
  // Not applicable cannot satisfy a requirement whose applicability is currently true.
  if (field.state !== "answered") return false;
  if (typeof field.value === "string" && !field.value.trim()) return false;
  if (policy === "exact" && field.value && typeof field.value === "object" && "kind" in field.value) {
    return field.value.kind === "exact";
  }
  return true;
}

export function evaluateCompletion(input: AuditJob, profile: CompletionProfile): {
  profileId: string; profileVersion: number; modules: Record<AuditModule, CompletionResult>;
  overall: CompletionResult; issues: AuditIssue[]; blocking: AuditIssue[]; units: RequirementUnit[]; canComplete: boolean;
} {
  if (!profile.id.trim() || !Number.isSafeInteger(profile.version) || profile.version < 1 ||
      typeof profile.requirement !== "function") throw new Error("An explicit, versioned completion profile is required.");
  const job = parseAuditJob(input);
  const observations = collectObservations(job);
  const issues = validateAudit(job, observations);
  const blocking = issues.filter(issue => issue.severity === "error" || profile.blocksValidation?.(issue));
  const units: RequirementUnit[] = [];
  const keys = new Set<string>();
  const counts = Object.fromEntries(AUDIT_MODULES.map((module) => [module, {
    applicableRequired: 0, satisfied: 0, undeterminedRequired: 0, started: false,
  }])) as Record<AuditModule, { applicableRequired: number; satisfied: number; undeterminedRequired: number; started: boolean }>;
  const record = (unit: RequirementUnit) => {
    if (keys.has(unit.key)) throw new Error(`Duplicate completion unit: ${unit.key}`);
    keys.add(unit.key);
    if (unit.applicability === "inapplicable") return;
    units.push(unit);
    const count = counts[unit.module];
    if (unit.applicability === "undetermined") count.undeterminedRequired++;
    else {
      count.applicableRequired++;
      if (unit.satisfied) count.satisfied++;
    }
    if (unit.applicability === "undetermined" || !unit.satisfied) issues.push({
      ruleId: unit.applicability === "undetermined" ? "applicability_undetermined" : "required_observation",
      severity: unit.applicability === "undetermined" ? "warning" : "error",
      module: unit.module, path: unit.path, entityId: unit.entityId,
      message: unit.applicability === "undetermined" ? "Answer the controlling observation to establish applicability." : unit.label,
    });
  };
  for (const observation of observations) {
    const count = counts[observation.module];
    if (observation.applicability === "inapplicable") continue;
    count.started ||= observation.field.state !== "unanswered";
    const policy = profile.requirement(observation, job);
    if (policy === null) continue;
    if (!["observation", "definitive", "exact"].includes(policy)) throw new Error(`Invalid response policy for ${observation.key}`);
    const applicability = combine(observation.applicability, profile.applies?.(observation, job) ?? "applicable");
    record({
      key: observation.path, kind: "observation", module: observation.module,
      path: observation.path, entityId: observation.entityId, applicability,
      satisfied: applicability === "applicable" && satisfies(observation, policy) &&
        !blocking.some(issue => issue.path === observation.path),
      label: policy === "observation" ? "Record this required observation or its unknown/not-observed state."
        : `A ${policy === "exact" ? "definite exact" : "definite"} observation is required by this profile.`,
    });
  }
  for (const unit of profile.units?.(job) ?? []) record({
    ...unit, satisfied: unit.applicability === "applicable" && unit.kind !== "evidence" && unit.satisfied,
  });
  function result(count: typeof counts[AuditModule], module?: AuditModule): CompletionResult {
    const attention = count.undeterminedRequired > 0 || blocking.some(issue => !module || issue.module === module);
    const complete = count.satisfied === count.applicableRequired && count.undeterminedRequired === 0;
    return {
      applicableRequired: count.applicableRequired, satisfied: count.satisfied,
      undeterminedRequired: count.undeterminedRequired,
      percentage: count.undeterminedRequired ? null : count.applicableRequired === 0
        ? 100 : Math.floor(count.satisfied / count.applicableRequired * 100),
      status: attention ? "needs_attention" : complete ? "complete" : count.started ? "in_progress" : "not_started",
    };
  }
  const modules = Object.fromEntries(AUDIT_MODULES.map((module) => [module, result(counts[module], module)])) as Record<AuditModule, CompletionResult>;
  const totals = Object.values(counts).reduce((sum, count) => ({
    applicableRequired: sum.applicableRequired + count.applicableRequired,
    satisfied: sum.satisfied + count.satisfied, undeterminedRequired: sum.undeterminedRequired + count.undeterminedRequired,
    started: sum.started || count.started,
  }), { applicableRequired: 0, satisfied: 0, undeterminedRequired: 0, started: false });
  return { profileId: profile.id, profileVersion: profile.version, modules, overall: result(totals), issues, blocking, units,
    canComplete: blocking.length === 0 && totals.undeterminedRequired === 0 && totals.satisfied === totals.applicableRequired };
}
