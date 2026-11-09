import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { AuditShell } from '../../src/audit-shell/AuditShell'
import { repository, testRepository } from './auditJobs.repository'
import { dashboardFixtureIds, seedDashboardFixtures } from './auditDashboard.fixtures'
import { workspaceHref } from '../../src/audit-shell/routes'
import '../../src/audit-shell/audit-shell.css'
import '../../src/audit-shell/jobs/jobs.css'
import { simulatedServiceTitanOwnership } from './fieldOwnership.fixture'

const root = document.getElementById('audit-root')
if (!root) throw new Error('Missing isolated test root.')
if (new URLSearchParams(location.search).has('dashboard-fixture')) {
  await seedDashboardFixtures(repository)
  if (!location.hash) location.hash = workspaceHref(dashboardFixtureIds[0])
}
const simulated = new URLSearchParams(location.search).has('ownership-fixture')
createRoot(root).render(<StrictMode><AuditShell repository={testRepository}
  resolveOwnership={simulated ? job => simulatedServiceTitanOwnership(job,
    new URLSearchParams(location.search).has('building-ownership-fixture')) : undefined} /></StrictMode>)
