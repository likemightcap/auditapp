import assert from 'node:assert/strict'
import test from 'node:test'
import { auditSections, parseAuditRoute, routeTitle, workspaceHref } from '../src/audit-shell/routes.ts'

test('empty and explicit recent-job routes have the same destination', () => {
  for (const hash of ['', '#', '#/', '#/jobs']) {
    assert.deepEqual(parseAuditRoute(hash), { page: 'recent' })
  }
})

test('new-job route is separate from a job identifier', () => {
  assert.deepEqual(parseAuditRoute('#/new'), { page: 'new' })
  assert.deepEqual(parseAuditRoute('#/jobs/new'), { page: 'dashboard', jobId: 'new' })
})

test('dashboard links round-trip opaque job identifiers without changing them', () => {
  for (const jobId of ['preview', 'job-123', 'floor/a #?% name', '客户-住宅', 'new']) {
    const href = workspaceHref(jobId)
    assert.ok(href.startsWith('#/jobs/'))
    assert.deepEqual(parseAuditRoute(href), { page: 'dashboard', jobId })
  }
})

test('all seven sections round-trip and preserve the workspace identifier', () => {
  assert.deepEqual(auditSections.map(({ title }) => title),
    ['Job', 'Building', 'Envelope', 'HVAC + DHW', 'Diagnostics & Safety', 'Layout', 'Review Audit'])
  for (const { id, title } of auditSections) {
    const route = parseAuditRoute(workspaceHref('job/audit 1', id))
    assert.deepEqual(route, { page: 'section', jobId: 'job/audit 1', section: id })
    assert.equal(routeTitle(route), title)
  }
})

test('every top-level route has a visible document heading', () => {
  assert.equal(routeTitle(parseAuditRoute('#/')), 'Recent Jobs')
  assert.equal(routeTitle(parseAuditRoute('#/new')), 'New Job')
  assert.equal(routeTitle(parseAuditRoute('#/jobs/preview')), 'Job Dashboard')
  assert.equal(routeTitle(parseAuditRoute('#/missing')), 'Page not found')
})

test('invalid routes are not silently redirected to a success-shaped page', () => {
  for (const hash of ['#/missing', '#/jobs/', '#/jobs//job', '#/jobs/a/unknown',
    '#/jobs/a/job/extra', '#/jobs/a/job/', '#/jobs/a/%6aob',
    '#/jobs/%/job', '#/jobs/%E0%A4%A/job', '#/jobs/%20/job', '#/jobs/%00/job',
    '#/jobs/%7F/job', '#/new/extra', '#audit-content', '/jobs/a']) {
    assert.deepEqual(parseAuditRoute(hash), { page: 'not-found' }, hash)
  }
})
