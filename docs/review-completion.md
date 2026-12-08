# Review and local completion

The [completion evaluator](../src/domain/validation/completion.ts) is the
authority for configured jobs. The shell receives a trusted policy catalog and
selects only the exact `review.profileId` and `review.profileVersion` stored on
the job. The production catalog of assigned templates is still empty. Audits
without an assigned template use the built-in
[default audit requirements](../src/domain/validation/defaultProfile.ts), which
remain the fallback after templates are introduced. The default set covers the
primary homeowner and phone, address and audit details, program, household and
bill availability, core building characteristics and conditional configuration
(garage, cantilever, recessed lighting), at least one attic/ceiling, wall, window and door
record, at least one heating/cooling system and water heater (unless scoped out), and a saved Home Layout. Optional notes, supplemental observations and individual safety items
are not required. Values Home Layout can supply (conditioned area, wall height,
orientation, garage and cantilever areas, foundation distribution) satisfy their
requirement without duplicate entry. Completing an audit against the default set
records its profile on the job. The configured example lives in a separate
[test page](../tests/fixtures/audit-review.html) and database.

Each applicable observation has one canonical path, with stable IDs for
repeatable records. The denominator is the number of applicable configured
units, not the number of fields, records, or sections visited. A policy can
select canonical observations, narrow their existing applicability, and add
explicit units such as “record at least one assembly” or “provide this evidence.”
The evaluator rejects duplicate unit keys. Optional and inapplicable observations
do not affect the denominator. Undetermined applicability blocks completion and
withholds the percentage until it is resolved. False and zero count when valid;
only the observation response policy accepts Unknown and Not Observed. Exact
measurement policies reject ranges and estimates. Evidence units are visible but
cannot be satisfied until a trusted association and verification mechanism exists.

The property ring, footer, chevrons, assessment panels and Review use the same
result. Review itself contributes no units. Subsection and record markers group
the existing units, rather than counting entries again. Editable canonical
fields in shared controls display a marker only for a configured requirement;
record editors without an exact field anchor fall back to the record or subsection.

## Findings and navigation

Review separates missing requirements, validation issues, safety findings and
informational differences. Canonical errors block local completion; policies
can promote selected validation warnings to blockers. Recorded immediate
dispositions and stopped testing stay visible even while other finding filters
are selected. Safety documentation alone does not change completion or decide
whether testing can proceed. Home Layout differences use the existing bridge
and tolerances and are not blockers. Review covers supported building/conditioned
area, foundation, attic totals, floor overlap above a garage, window count and
recorded blower-door volume; there is no invented mapped door count.

Finding links use save-protected audit navigation. They select the matching
subsection and, for anchored records, open the existing editor. Canonically
anchored controls receive focus. Where an exact target is unavailable, the
nearest subsection or record is the resolution context. The Review chevron
returns to the summary.

## Status and deferred work

Draft and In Progress remain stored audit statuses. Ready for Review is
derived from the active policy, blocking findings and current observations.
Local completion requires explicit confirmation and uses a revision-checked
repository transaction that evaluates the stored audit again. Reopen sets the
status to In Progress. Subsequent saves of configured completed audits,
measurement overrides, and associated Layout edits conservatively reopen the
audit. Save failures and revision conflicts are reported without overwriting
another revision. Existing submitted records are distinct; there is no new
external submission path.

Phase 10B must supply validated published versions, a stable company-owned
template catalog and explicit version assignment. A later version must not
replace a job's pinned version. Company permissions, actual photo/document
associations, external submission and template authoring are not part of 10A.
