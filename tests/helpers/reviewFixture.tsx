import { createRoot } from 'react-dom/client'
import { AuditShell } from '../../src/audit-shell/AuditShell'
import { createAuditJob } from '../../src/domain/audit/model'
import { answered } from '../../src/domain/audit/fields'
import type { CompletionProfile } from '../../src/domain/validation/completion'
import { IndexedDbAuditRepository } from '../../src/repositories/IndexedDbAuditRepository'
import '../../src/audit-shell/audit-shell.css'
import '../../src/audit-shell/jobs/jobs.css'

const repository = new IndexedDbAuditRepository({ databaseName: 'audit-app-audit-records-test-review' })
const profile: CompletionProfile = {
  id: 'review-demo', version: 1,
  requirement: field => ['/property/addressLine1', '/building/yearBuilt'].includes(field.path) ? 'definitive' : null,
}
const id = 'configured-review-fixture'
if (!await repository.get(id)) {
  const job = createAuditJob()
  job.id = id
  job.property.addressLine1 = answered('10 Review Demo Way')
  job.review = { ...job.review, profileId: profile.id, profileVersion: profile.version }
  await repository.create(job)
}
createRoot(document.getElementById('audit-root')!).render(
  <AuditShell repository={repository} completionProfiles={[profile]} policyLabel="Development fixture only · Review demo v1" />,
)
