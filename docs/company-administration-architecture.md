# Company administration and external field ownership

Status: Phase 5 refinement design, not an operational authentication,
administration, or integration platform. Baseline Phase 5 was reviewed, tested
(95 tests, strict types, both builds, pinned map output), and checkpointed in
`c542ae0`. Refinement changes are included in the Phase 5 controls checkpoint.

## Implemented now

- Ordinary Job fields use normal inputs. Input/clear actions derive canonical
  answered/unanswered states. Merely opening/focusing a saved observation never
  changes its state, reason, value, or provenance.
- Existing Unknown/Not observed/Not applicable observations display a compact
  explanatory line. Their contextual details allow an explicit change/reset.
  Blank input retains such a state; entering a nonblank value replaces it.
  Household, utility access, and concerns offer inline Unknown choices rather
  than advanced observation menus. No "Value entered" selector is
  required to type.
- [AuditFieldInput](../src/audit-shell/fields/AuditFieldInput.tsx) is a reusable
  presentation component independent of JobSession, IndexedDB, and providers.
  [fieldInput](../src/audit-shell/fields/fieldInput.ts) defines tested input
  transitions. Existing canonical parsing, validation, and sparse writes remain.
- [fieldOwnership](../src/domain/audit/fieldOwnership.ts) defines a **separate
  versioned metadata contract**, parser, source labels, and editability rules.
  It is not added to saved AuditJob v1 records or another browser database.
- Job sessions accept an optional resolver for this metadata. The production
  application does not install one: all current manually created jobs remain
  editable. Only the development test harness supplies simulated ownership.
  Simulation captions explicitly say **Test simulation - no live synchronization**.
  Fixtures contain no provider account/record IDs, tokens, or credentials.
- Managed values are neutral, focusable, selectable read-only controls, not
  disabled/error controls. Captions are grouped by source/status; each field
  also has accessible source text and a native tooltip. Non-managed fields in
  the same section remain editable.
- The session and sparse patch builder both reject managed-field edits.
  Revision conflict review rechecks ownership before applying local changes.
  A draft that becomes managed remains separately labeled until the user
  explicitly discards it and accepts the saved managed value.

These browser rules prevent accidental edits; **they are not security or
server-side authorization**. No client-supplied `mode: verified`, role, company
ID, lock flag, or metadata resolver can constitute authenticated proof.

## Ownership metadata contract

The context is bound to `jobId`, exact aggregate `revision`, contract `version`,
and `mode` (`verified` or `simulation`). Per-field metadata contains:

| Property | Meaning |
| --- | --- |
| `fieldKey` | Stable canonical target: `/property/city`, or e.g. `/customer/owners/<encoded-entity-id>/name`; never labels or array indices |
| `source` | `manual`, `measured`, `imported`, `modeling_assumption`, `servicetitan`, `snuggpro`, `companycam`, `map_geometry`, `calculated` |
| `externalRecord` | Nullable scoped reference: connection ID, provider environment/account, record type and record ID; no credentials |
| `lastSyncedAt` | Nullable verified timestamp, not a fabricated synchronization time |
| `authoritative` | Whether ordinary edits must be prevented |
| `editability` | `editable` / `read_only`, separate from origin |
| `lastChangedByUserId` | Nullable real internal actor identity; no placeholder user |
| `syncStatus` | `not_connected`, `pending`, `synced`, `stale`, `unavailable`, `disconnected`, `conflict`, `missing` |

Duplicate keys and mismatched jobs/revisions fail explicitly. A verified
external entry requires a scoped record reference. `synced` requires a time.
Unknown codes fail validation. A generic legacy `imported` provenance does not
identify ServiceTitan, and a populated external job ID does not verify a match.

Authoritative/read-only fields remain locked when stale, unavailable,
disconnected, missing, or conflicted. No silent unlock/fallback to manual
ownership is performed. A non-authoritative value may be editable; source alone
does not determine authority. Overrides are a future explicit, permissioned
backend command with a reason/history record, not a writable UI toggle.

The future authenticated adapter must deliver a complete, revision-bound
ownership projection for all managed fields. It must not use `null` (the
current local/manual mode) to mean a failed ownership lookup for a linked job;
it must surface an error and retain the last verified state. Resolve metadata
again when account, policy, membership, or record revisions change. The current
resolver is synchronous scaffolding, not a network/sync client.

## Future multi-tenant entities (design only)

Use opaque stable internal IDs, not provider IDs as primary keys. Every
company-owned entity has an immutable company scope. Names are display text.

| Entity | Core identity/relationships |
| --- | --- |
| `Company` | `id`, profile/legal/display name, contact details, lifecycle status |
| `User` | Global `id`, authenticated identity-provider subject; no company role on the global user |
| `CompanyMembership` | `id`, `companyId`, `userId`, active/inactive status; unique company/user pair; multiple memberships supported |
| `Role` | `id`, `companyId`, stable role code and capability grants; company-scoped customization |
| `Permission` | Stable capability code with explicit resource/action semantics |
| `MembershipRole` | Company-scoped membership-to-role relation, supporting more than one role |
| `AuditJob` ownership envelope | `companyId`, real `createdByUserId`, assignment/membership references, audit aggregate ID, template assignment, revision |
| `JobAssignment` | Company/job/membership relationship; one auditor is not assumed |
| `AuditTemplate` / `AuditTemplateVersion` | Company-scoped ID plus immutable published version and requirements snapshot/hash |
| `CompanySettings` | Versioned company profile, workflow and operational configuration |
| `IntegrationConnection` | Company/provider/environment/account scope, status, public configuration; backend-only secret reference stored separately |
| `ExternalRecordLink` | Company, connection, provider environment/account, local job/entity ID, external record type/ID, match-verification status |
| `FieldOwnership` / change history | Company/job/stable-field scope; source, authority, status, actor, immutable before/after changes and policy revision |

No synthetic company or user is assigned to current local records. Existing
auditor-name text is not a user identity. Existing ServiceTitan `tenantId` and
Snugg Pro `companyId` are provider scope, **not the application's company ID**.

All future queries, mutations, caches, queues, background jobs, exports, media,
and webhook routing must carry authenticated company scope. Check membership
and job authorization server-side, including every nested entity reference.
Use company-scoped foreign keys/uniqueness and database isolation controls as
defense in depth. Do not trust a request's `companyId` or a frontend role.
External IDs are unique only within provider/connection/environment/account
scope. Never globally look up an external job/photo ID without that scope.

Account/company switching must terminate subscriptions, clear prior-company
views and sensitive caches, invalidate requests, and isolate unsynced drafts.
Unsent changes must be reconciled before switching/destroying their context.
Browser caches are convenience, not a security boundary; device-sharing,
retention, logout cleanup, and offline authorization need a separate design
before multi-company rollout.

## Capability-based roles (planned, not enforced today)

Suggested initial role codes: `company_admin`, `manager`, `auditor`. Roles
aggregate capabilities; backend resource checks still constrain each operation.

| Capability codes | Admin | Manager default | Auditor default |
| --- | --- | --- | --- |
| `company.settings.manage`, `members.manage`, `roles.manage` | Yes | No | No |
| `templates.manage`, `requirements.manage` | Yes | Explicit grant only | No |
| `integrations.manage`, `integration_sync.configure` | Yes | No | No |
| `audits.read_company`, `workflow.manage` | Yes | Grant based on operational role | No |
| `audits.assign`, `audits.review`, `audits.approve`, `reports.read` | Yes | Explicit grant | No |
| `audits.read_assigned`, `audits.edit_assigned`, `evidence.add`, `layout.use` | Within company policy | Within company policy | Authorized assignments |
| `audits.submit_review` | Within workflow policy | Within workflow policy | When granted |
| `fields.override_authority` | Explicit audited operation, not implicit source editing | No default | No default |

Managers do not inherit integration administration. Auditors cannot change
templates, company settings, memberships, permissions, or managed values.
Assignment and active membership checks apply even when a capability is present.
There should be **no employee-facing API capability to retrieve secrets**.
Even admins should connect/revoke/rotate credentials rather than retrieve raw
secrets through ordinary application APIs. Audit privilege changes and reject
cross-company grants. Prevent accidental removal of the last active admin.

## Future Admin Settings

Keep administration separate from the field workspace:

- Company Profile: display/legal name, contact information.
- Employees: membership lifecycle, job authorization/assignment, roles/grants.
- Audit Templates: versioned sections/options/requirements/completion policies.
- Integrations: connection/health/mapping/sync settings for each provider.
- Workflow: assignments, audit states, review/approval, submission policy.

No operational Admin navigation, invitation screens, login, credential form,
or connection button is added now. Navigation visibility is only a UX layer;
the backend must reject unauthorized requests independently.

## Templates, validation and completion

The existing applicability walker, source-aware catalogs, and completion engine
remain the foundation. Publish immutable template versions containing included
sections, optional/required field codes, conditional/program rules, allowed
options, diagnostic tests, review steps, integration mappings, and submission
capabilities. Runtime-validate these policies; do not execute arbitrary template
code. Company catalogs may extend approved codes without changing historical
meanings. Removed options must remain readable in old assigned versions.

Assign an exact template ID/version and equivalent immutable policy snapshot or
content hash to a job. New versions apply to new jobs; migrating existing jobs
requires explicit review and an audit trail. Existing completion history must
not change silently when an admin publishes a template.

`review.profileId/profileVersion` are present today, but are not proof of a
published company template or executable policy. No company/program requiredness
has been approved. Existing jobs stay **Not configured**. The
[Review and completion contract](./review-completion.md) describes what a future
template provider must supply. Authoring, publication, permission grants, and
submission rules remain deferred.

## Linking a manual job: future backend transaction

1. Authorize the actor, active company membership, target audit, connection and
   linking capability. Validate provider/environment/account scope.
2. Fetch permitted customer/location/service-job data through that company's
   backend connection. Verify their relationships and show a match preview.
   Never match solely by a name/address string or an unverified client ID.
3. Pin the mapping/ownership policy version and validate each supported value.
   Obtain explicit confirmation for conflicting customer/property identity.
4. Preserve prior manual fields/provenance and actor/reason in immutable history.
   Build a sparse patch only for verified authoritative targets. Do not replace
   owners/contacts arrays or the whole aggregate; use stable entity IDs.
5. Atomically check job/policy revisions, write values, links, ownership metadata,
   status/timestamps/history, and increment the aggregate revision. Reject
   concurrent edits; idempotent retries must not duplicate entities or events.
6. Return the updated aggregate and ownership projection. Refresh header/list,
   lock only designated employee fields, and preserve unrelated measurements.
7. On missing external values, expose `missing`, not fabricated empty strings,
   zeros, or a silent "synced" state. Decide field-specific retention versus
   explicit clearing in an approved policy/history operation. Do not confuse
   unknown observation state with sync health.
8. On timeout, stale data, disconnect, or conflict, retain last verified values
   and authority, show the correct state, and let authorized admins resolve it.
   Audit every override/relink/disconnect. Disconnection alone must not silently
   release locks or delete information.

Provider adapters, scope/identity verification, sparse atomic sync/history,
idempotency, durable outbox/retry, conflict policy, and link confirmation UI are
**not implemented in this refinement**.

## Provider-specific integration boundaries

Public documentation reviewed for this design on 2026-11-03:

- **ServiceTitan:** [welcome](https://developer.servicetitan.io/docs/getting-started/welcome)
  and [APIs](https://developer.servicetitan.io/docs/apis). These pages are
  JavaScript-rendered; static retrieval did not expose the API specifications.
  Do not treat this design as verified endpoint, authentication, scope, or
  webhook implementation. Before implementation verify current backend
  authentication, tenant/environment scoping, permitted customer/location/job/
  appointment endpoints, rate limits, and available event capabilities.
  Field authority/mappings require explicit approval, not all customer fields
  locked just because an external job identifier exists.
- **Snugg Pro:** [API reference](https://app.snuggpro.com/apidocs/) and
  [API access](https://support.snuggpro.com/en/articles/8285282-api-access).
  The support article describes company/program-admin API keys and HMAC-SHA256
  request signing using Authorization/X-Date; do not model it as another
  provider's OAuth flow. It links separate webhook guidance; specific events,
  signature verification, delivery guarantees, supported fields and write
  semantics must be reverified before implementing. No speculative Snugg
  equipment defaults or ambiguous PDF mappings are introduced.
- **CompanyCam:** [Integration Documentation](https://help.companycam.com/en/articles/15949273-building-custom-integrations-with-companycam-s-api),
  [developer collection](https://help.companycam.com/en/collections/19730930-developer-api),
  and [Developer Portal](https://developers.companycam.com/).
  The current guidance describes REST Projects/Photos operations, Applications
  separate from Application Keys, permission tiers, and application OAuth 2.0
  for customer-installed marketplace integrations. It explicitly directs new
  development to the current portal, replacing the old docs. Do not build on
  the legacy API. Verify current endpoint versions, scopes, photo permissions,
  webhook events/signatures, rate limits, and marketplace approval needs before
  implementation. Photos are scoped evidence references, not implied ownership
  of audit measurement values.

All tokens, keys, secrets, signing and webhook verification belong in a secure
backend/secret store. No credentials in components, IndexedDB, localStorage,
Vite environment variables exposed to clients, bundles, or frontend-readable
configuration. Use least privilege, rotation, revocation, redacted logs, webhook
replay/idempotency protection, and provider-specific verification. Never assume
the providers share authentication or synchronization semantics.

### Deferred photo capture and evidence

**Take Photos** will open an in-app device-camera capture workflow.
**Add Photos** will select existing photos from the device or, when configured,
the associated CompanyCam project. Both paths should support associations with
the audit job, primary section, subsection, equipment or assembly record, and
a future photo checklist requirement when applicable.

When CompanyCam is configured, new photos should upload to the associated
project and Home Audit should retain the necessary external references, not
permanently duplicate every image on-device. Offline captures must remain
locally available while pending and must not be discarded until upload is
confirmed. When CompanyCam is not configured, a local photo workflow should
still be available. Use the current CompanyCam API, not its deprecated legacy
API, when implementation begins.

Cleanup Pass 3 supports local image import and a user-initiated browser
camera picker (`capture="environment"`). The browser may offer ordinary file
selection instead; physical camera and permission behavior depends on the
device and installed PWA. Accepted images are local-only IndexedDB blobs, not
cloud-backed and not part of audit JSON. Clearing site data can remove them.
Photo assets and job/section assignments have separate IDs, with optional
subsection, assessment record, and future checklist references. Unassigning
does not delete the source image from the device or CompanyCam.

Keep internal AuditJob IDs distinct from external CompanyCam Project IDs.
Future authorized users can link an existing Project or create and link a new
one; never infer a link from address equality or duplicate a project on retry.
No Project picker or provider connection exists in this release. A future
provider adapter should accept an authorized Project link, list that Project's
media, and save external references with stable photo IDs, handling expired
access and revoked permissions. Company credentials must stay server-side.
Without a valid link, retain the local workflow.

Before implementing camera handoff, verify the documented
[`ccam://camera/<project_id>` mobile deep link](https://docs.companycam.com/docs/mobile-deep-links)
on target devices and PWA configurations. A Project handoff does not prove a
capture succeeded or identify which new photo belongs to the audit section;
require explicit attribution or a verified provider workflow. See
[CompanyCam Projects](https://help.companycam.com/en/articles/16416068-projects-explained)
and the current API documentation above. No remote calls, credentials,
authentication, uploads, or webhooks are implemented.

A comprehensive photo checklist and evidence workflow is deferred. It may
connect company-created audit templates, required observations, and overall
audit completion.

### Deferred document scanning

Document scanning is separate from ordinary audit photography, CompanyCam, and
required photo evidence. Future uses include paper layouts, utility bills,
diagnostic reports, and equipment documentation. Capture, cropping, perspective
correction, multipage documents, OCR, and structured extraction with auditor
review are possibilities, not implemented behavior.

Scanned documents will need their own ownership, storage, and association
contracts. Do not assume CompanyCam is the document store. Keep original scanned
documents separate from extracted audit data and from photo checklist evidence.
Phase 9B offers only a disabled Scan Paper Layout action; it adds no capture,
processing, extraction, or document storage.

## Current schema review and migration approach

AuditJob v1 already has stable aggregate/nested IDs, transactional revisions,
timestamps, per-answer provenance, scoped ServiceTitan/Snugg links/mappings,
sync metadata, and profile/version references. It does **not** have authenticated
company/user ownership, assignments, roles, CompanyCam links, field-level
authority/history, or published-template snapshots.

Those missing associations cannot be populated honestly today. Adding nullable
company IDs now would not create tenancy and would force a migration without
implementing its trust boundary. Therefore **AuditJob schema version and
IndexedDB database version remain 1; no migration runs**. Source metadata is a
non-persisted contract, not hidden additions accepted by the strict v1 parser.
Compatibility tests load/save v1 records and preserve observations, reasons,
provenance, entity IDs, integrations and unrelated modules.

Before a separately approved backend phase:

1. Back up/export local aggregates; publish explicit, runtime-validated schema
   migrations and forward-version rejection. Keep stable IDs and provenance.
2. Add company/creator/assignment/template/link/ownership envelopes in a
   versioned contract; migrate atomically without clearing the current store.
   Initially classify old records as **unclaimed local**, not as belonging to a
   guessed company/admin/creator.
3. Require an authenticated authorized import/claim operation, explicit company
   selection, record review, collision detection and ownership assignment.
   Preserve historic unknown creator identities; track the actual importer
   separately.
4. Introduce a company-scoped repository interface and backend authorization,
   then a separately designed scoped local cache/outbox. Test partial
   migration/recovery, multi-tab concurrency, data export, changed membership,
   cross-company IDs, offline edits and rollback before rollout.
5. Pin template versions and migrate legacy integration references only after
   verifying the correct company's provider connection and relationships.

No local IndexedDB layout or frontend lock can provide secure multi-company
isolation. Real multi-company deployment remains blocked until authenticated
backend tenancy, authorization, retention, and device policies are implemented.

## Remaining decisions

Approve backend/authentication/hosting and offline-cache policy; exact default
capability grants; company/job assignment rules; ServiceTitan authoritative-field
mapping and missing-value policy; admin override/relink history rules; canonical
CompanyCam evidence associations; immutable template publishing/migration rules;
provider approvals/scopes/events; data retention, export and shared-device
handling. None requires inventing identities or modifying working local records
in this phase.

The original map remains protected and separate. Source ownership support for
`map_geometry` is a contract code, not map-derived calculations, automatic map
saving, map association, or authorization to change map code.

## Refinement files and verification

| Change | Files |
| --- | --- |
| Added reusable presentation/transitions | [AuditFieldInput.tsx](../src/audit-shell/fields/AuditFieldInput.tsx), [fieldInput.ts](../src/audit-shell/fields/fieldInput.ts) |
| Added non-persisted ownership contract | [fieldOwnership.ts](../src/domain/audit/fieldOwnership.ts) |
| Updated Job adapter, sessions and presentation | [fields.ts](../src/audit-shell/job-info/fields.ts), [JobSession.ts](../src/audit-shell/job-info/JobSession.ts), [useJobSession.ts](../src/audit-shell/job-info/useJobSession.ts), [JobInformation.tsx](../src/audit-shell/job-info/JobInformation.tsx), [job-information.css](../src/audit-shell/job-info/job-information.css) |
| Wired optional ownership resolver | [AuditShell.tsx](../src/audit-shell/AuditShell.tsx) |
| Added tests and explicit simulation fixture | [auditFieldRefinement.test.mjs](../tests/auditFieldRefinement.test.mjs), [fieldOwnership.fixture.ts](../tests/helpers/fieldOwnership.fixture.ts) |
| Updated native browser helpers and fixture boundary checks | [auditJobInformation.browser.mjs](../tests/helpers/auditJobInformation.browser.mjs), [auditJobs.browser.tsx](../tests/helpers/auditJobs.browser.tsx), [verifyShellBuild.mjs](../tests/verifyShellBuild.mjs) |
| Documentation | This guide, [Phase 5 guide](./phase-5-job-information.md), [README](../README.md) |

Verification completed:

- **107 tests pass**: all 95 prior tests (including 12 map tests) plus 12
  refinement tests covering normal editing/clearing, explicit observations,
  rendered read-only controls, source/scoping validation, stable entity
  targeting, sparse guarded writes, managed-field conflict recovery, and v1
  compatibility without migration.
- Strict audit/shell TypeScript, both production builds, focused lint, browser
  helper syntax, and pinned map JavaScript/CSS/PWA checks pass. No dependencies
  or protected map files changed. The existing map bundle-size warning remains.
- Native browser tests pass for entry and clearing via real keyboard/focus,
  autosave/cursor retention, retries, conflict review, source-mode read-only
  values, unrelated note saves, existing dashboard/history/job isolation, and
  missing/deleted records. Source simulation neither creates external IDs nor
  changes the stored v1 shape.
- **104 manual form layout checks** across all eight subsections at 1024x768,
  768x1024, 1180x820, 820x1180, 1440x900, 390x844, and 1024x500, with both
  sidebar states above phone width. **24 managed-field layout checks** cover
  Customer/Property/Audit at all four tablets in both states.
- **56 existing shell-page checks** plus navigation checks pass at the four
  primary tablets. No document-level overflow; inputs and actions retain
  comfortable touch dimensions. Keyboard simulations pass at all four tablets
  and phone width with a 360px visual viewport and 42px offset.
- Exact-size manual landscape/portrait and explicitly labeled source-simulation
  screenshots were captured using an isolated Chrome profile with synthetic
  data. Physical-device keyboard/browser chrome testing remains recommended.

Preview: **http://127.0.0.1:5191/audit.html**. Open/create a local job, then
choose JOB. This normal entry has no simulated ownership or live integration.

Development-only source checks use a separate origin with
`/tests/fixtures/audit-jobs.html?dashboard-fixture&ownership-fixture`.
`runManagedJobChecks()` in the browser helper verifies read-only presentation
and a permitted note save. Use fresh fixtures for `runJobInformationChecks()`;
its scenarios deliberately change their synthetic records. Never seed fixtures
into the review origin or a user's database.
# Utility provider catalog context (deferred)

The current Gas and Electric Utility dropdowns use separate local development defaults
and an Other / Exact entry. These are not a universal catalog or a Funding Program lookup.
Heating Oil Company and Propane Supplier are intentional delivered-fuel choices, not
assertions that either is a natural-gas utility.

Future catalog resolution should use the job's published template/version and company,
location and program context. Use verified Snugg Pro program/job options where the API
actually exposes them, with approved company/admin overrides; otherwise fall back to
company/template options, context-appropriate local defaults, or manual entry. Keep stable
provider identities, source attribution, and the job's original option context. A catalog
update must not rewrite historical selections; unavailable values remain visible as
retained selections. Administrators may eventually configure catalogs and template
assignments; field employees should not get company-wide editing permissions by default.

Verify supported endpoints before implementation: [API reference](https://app.snuggpro.com/apidocs/),
[OpenAPI description](https://app.snuggpro.com/apidocs/swagger.json),
[API access](https://support.snuggpro.com/en/articles/8285282-api-access), and
[utility provider rate configuration](https://support.snuggpro.com/en/articles/17612102-configure-utility-provider-rates).
The provider-rate UI is not evidence of a public provider-list endpoint. No API, admin UI,
credentials, or synchronization are implemented here.
