import { parseAuditJob, type AuditJob } from "../audit/model.ts";
import { collectObservations, type AuditModule, type AuditObservation } from "./applicability.ts";
import { validateAudit, type AuditIssue } from "./validateAudit.ts";

export type ResponsePolicy = "observation" | "definitive" | "exact";
export interface CompletionProfile {
  id: string;
  version: number;
  requirement(observation: Readonly<AuditObservation>): ResponsePolicy | null;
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
  overall: CompletionResult; issues: AuditIssue[];
} {
  if (!profile.id.trim() || !Number.isSafeInteger(profile.version) || profile.version < 1 ||
      typeof profile.requirement !== "function") throw new Error("An explicit, versioned completion profile is required.");
  const job = parseAuditJob(input);
  const observations = collectObservations(job);
  const issues = validateAudit(job, observations);
  const counts = Object.fromEntries(AUDIT_MODULES.map((module) => [module, {
    applicableRequired: 0, satisfied: 0, undeterminedRequired: 0, started: false,
  }])) as Record<AuditModule, { applicableRequired: number; satisfied: number; undeterminedRequired: number; started: boolean }>;
  for (const observation of observations) {
    const count = counts[observation.module];
    if (observation.applicability === "inapplicable") continue;
    count.started ||= observation.field.state !== "unanswered";
    const policy = profile.requirement(observation);
    if (policy === null) continue;
    if (!["observation", "definitive", "exact"].includes(policy)) throw new Error(`Invalid response policy for ${observation.key}`);
    if (observation.applicability === "undetermined") {
      count.undeterminedRequired++;
      issues.push({
        ruleId: "applicability_undetermined", severity: "warning", module: observation.module,
        path: observation.path, entityId: observation.entityId, message: "Answer the controlling observation to establish applicability.",
      });
      continue;
    }
    count.applicableRequired++;
    const invalid = issues.some((issue) => issue.severity === "error" && issue.path === observation.path);
    if (satisfies(observation, policy) && !invalid) count.satisfied++;
    else issues.push({
      ruleId: "required_observation", severity: "error", module: observation.module,
      path: observation.path, entityId: observation.entityId,
      message: policy === "observation" ? "Record this required observation or its unknown/not-observed state."
        : `A ${policy === "exact" ? "definite exact" : "definite"} observation is required by this profile.`,
    });
  }
  function result(count: typeof counts[AuditModule], module?: AuditModule): CompletionResult {
    const attention = issues.some((issue) => (!module || issue.module === module) &&
      (issue.severity === "warning" || (issue.severity === "error" && issue.ruleId !== "required_observation")));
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
  return { profileId: profile.id, profileVersion: profile.version, modules, overall: result(totals), issues };
}
