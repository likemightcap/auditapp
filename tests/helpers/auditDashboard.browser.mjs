import { controls, repository } from './auditJobs.repository.ts'
import { dashboardFixtureIds, seedDashboardFixtures } from './auditDashboard.fixtures.ts'
import { auditSections, parseAuditRoute, workspaceHref } from '../../src/audit-shell/routes.ts'
import { checkAuditViewport } from './auditShell.browser.mjs'

const assert = (condition, message) => { if (!condition) throw new Error(message) }
const tick = () => new Promise((resolve) => setTimeout(resolve, 30))
async function wait(check, label) {
  const deadline = performance.now() + 10000
  while (!check()) {
    if (performance.now() > deadline) throw new Error(`Timed out: ${label}`)
    await tick()
  }
}
const loadedId = () => document.querySelector('.audit-record-summary')?.dataset.jobId
async function open(id, section) {
  location.hash = workspaceHref(id, section)
  await wait(() => loadedId() === id && document.querySelector('h1')?.textContent ===
    (section ? auditSections.find(({ id: key }) => key === section).title : 'Job Dashboard'), 'selected workspace')
  await tick()
}

export function checkDashboardViewport() {
  const result = checkAuditViewport()
  const workspace = document.querySelector('.audit-workspace')
  const cards = [...document.querySelectorAll('.audit-section-card')]
  assert(cards.length === 6, 'Expected six primary cards')
  assert(cards.every((card) => card.querySelector('.audit-completion-state')?.textContent === 'Not configured'), 'Speculative completion')
  assert(!document.querySelector('progress, [aria-valuenow]'), 'Numerical progress without approved requirements')
  const targetTablet = innerWidth >= 768 && innerHeight >= 768
  const bounds = workspace.getBoundingClientRect()
  for (const element of [...cards, document.querySelector('.audit-review-action')]) {
    const rect = element.getBoundingClientRect()
    assert(rect.height >= 44 && rect.width >= 44, 'Small dashboard target')
    assert(element.scrollHeight <= element.clientHeight + 1 && element.scrollWidth <= element.clientWidth + 1, 'Card text clipped')
    if (targetTablet) assert(rect.top >= bounds.top && rect.bottom <= bounds.bottom + 1 &&
      rect.left >= bounds.left && rect.right <= bounds.right + 1, 'Tablet dashboard action clipped')
  }
  return result
}

export async function runAuditDashboardChecks() {
  await seedDashboardFixtures(repository)
  const [first, second] = dashboardFixtureIds
  const before = JSON.stringify(await repository.get(first))
  const passed = []
  const mismatches = []
  const observer = new MutationObserver(() => {
    const active = document.querySelector('#audit-navigation a[aria-current="page"]')
    const route = parseAuditRoute(active?.getAttribute('href') ?? '')
    if (loadedId() && 'jobId' in route && loadedId() !== route.jobId) mismatches.push([loadedId(), route.jobId])
  })
  observer.observe(document.querySelector('.audit-shell'), { subtree: true, attributes: true, childList: true, characterData: true })
  try {
  await open(first)
  checkDashboardViewport()
  assert(document.querySelector('.audit-record-summary').textContent.includes('Sample Customer A'), 'Wrong selected customer')
  passed.push('Selected canonical job and neutral completion despite profile metadata')

  for (const { id: section } of auditSections) {
    const startReads = controls.gets.length
    document.querySelector(section === 'review' ? '.audit-review-action' : `.audit-section-card[href="${workspaceHref(first, section)}"]`).click()
    await wait(() => loadedId() === first && document.querySelector('h1').textContent === auditSections.find(({ id }) => id === section).title, section)
    assert(controls.gets.length === startReads + 1, 'Header/content duplicated repository reads')
    assert(document.querySelector('.audit-record-summary').textContent.includes('100 Example Street'), 'Context lost in module')
    for (const link of document.querySelectorAll('a[href^="#/jobs/"]')) {
      assert(parseAuditRoute(link.getAttribute('href')).jobId === first, 'Module navigation lost job ID')
    }
    if (section === 'layout') {
      const map = document.querySelector('.audit-map-note a')
      assert(map.getAttribute('href') === './index.html' && map.target === '_blank' &&
        map.rel.includes('noopener') && map.rel.includes('noreferrer'), 'Map boundary changed')
      assert(document.querySelector('.audit-layout-limits').textContent.includes('not linked to this job'), 'False map association')
    }
    document.querySelector('.audit-page-heading a').click()
    await wait(() => loadedId() === first && !!document.querySelector('.audit-dashboard'), 'return to dashboard')
  }
  passed.push('Six cards, Review, all module/pager/sidebar IDs, shared read, and dashboard return')

  await open(second, 'building')
  assert(document.querySelector('.audit-record-summary').textContent.includes('Sample Customer B'), 'Wrong second customer')
  assert(!document.querySelector('.audit-record-summary').textContent.includes('Sample Customer A'), 'Previous customer leaked')
  assert([...document.querySelectorAll('a[href^="#/jobs/"]')].every((a) => parseAuditRoute(a.getAttribute('href')).jobId === second), 'Opaque ID lost')
  history.back()
  await wait(() => loadedId() === first && !!document.querySelector('.audit-dashboard'), 'browser Back')
  history.forward()
  await wait(() => loadedId() === second && document.querySelector('h1').textContent === 'Building', 'browser Forward')
  passed.push('Opaque IDs, A/B isolation, browser Back/Forward')

  controls.holdGetId = first
  controls.releaseGet = null
  location.hash = workspaceHref(first)
  await wait(() => !!controls.releaseGet && !!document.querySelector('.audit-loading'), 'held job read')
  assert(!loadedId() && !document.querySelector('.audit-section-card'), 'Loading displayed stale context/cards')
  await open(second)
  controls.holdGetId = null
  controls.releaseGet()
  await tick()
  assert(loadedId() === second, 'Late first-job read overwrote second-job context')
  passed.push('Pending identity cleared and stale completion ignored')

  controls.getReplacementId = second
  location.hash = workspaceHref(first)
  await wait(() => !!document.querySelector('.audit-storage-notice'), 'mismatched repository result')
  assert(!loadedId(), 'Mismatched job data was rendered')
  controls.getReplacementId = null
  document.querySelector('.audit-storage-notice button').click()
  await wait(() => loadedId() === first, 'identity mismatch retry')
  passed.push('Mismatched repository identity rejected with explicit retry')

  controls.getError = 'storage_failure'
  location.hash = workspaceHref(first, 'testing')
  await wait(() => !!document.querySelector('.audit-storage-notice'), 'read failure')
  assert(!loadedId(), 'Error retained stale identity')
  controls.getError = null
  document.querySelector('.audit-storage-notice button').click()
  await wait(() => loadedId() === first, 'read retry')
  assert(JSON.stringify(await repository.get(first)) === before, 'Navigation mutated canonical job')
  passed.push('Explicit read errors, retry, and no writes while navigating')

  const job = await repository.get(second)
  await open(second)
  await repository.delete(second, job.revision)
  document.querySelector('.audit-section-card').click()
  await wait(() => document.querySelector('.audit-placeholder h2')?.textContent === 'Job not found in this browser', 'deleted job on module navigation')
  assert(!loadedId() && !document.querySelector('.audit-section-card'), 'Deleted job remained active')
  location.hash = '#/jobs/nonexistent-dashboard-fixture'
  await wait(() => document.querySelector('.audit-placeholder h2')?.textContent === 'Job not found in this browser' &&
    document.querySelector('#audit-navigation a[aria-current]')?.getAttribute('href') === '#/jobs/nonexistent-dashboard-fixture', 'missing job')
  assert(await repository.get('nonexistent-dashboard-fixture') === null, 'Missing record was auto-created')
  passed.push('Deleted and missing jobs clear context and are never recreated')
  await open(first)
  assert(mismatches.length === 0, `A rendered navigation frame leaked another job: ${JSON.stringify(mismatches)}`)
  passed.push('No rendered header/navigation identity mismatch during transitions')
  return { passed, firstId: first }
  } finally {
    observer.disconnect()
  }
}
