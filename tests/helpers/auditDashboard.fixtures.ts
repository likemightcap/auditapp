import type { AuditRepository } from '../../src/repositories/AuditRepository'
import { buildNewJob, emptyNewJob } from '../../src/audit-shell/jobs/jobDetails'

export const dashboardFixtureIds = ['dashboard-fixture-a', 'dashboard/fixture b?#'] as const

export async function seedDashboardFixtures(repository: AuditRepository) {
  for (const [index, id] of dashboardFixtureIds.entries()) {
    if (await repository.get(id)) continue
    const job = buildNewJob({
      ...emptyNewJob,
      customerName: index === 0 ? 'Sample Customer A' : 'Sample Customer B',
      addressLine1: index === 0 ? '100 Example Street' : '200 Sample Avenue',
      city: 'Example City', state: 'NJ', postalCode: '00123', auditDate: '2026-10-18',
    })
    job.id = id
    job.review.profileId = 'unapproved-profile-metadata'
    job.review.profileVersion = 1
    await repository.create(job)
  }
}
