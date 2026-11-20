import { controls, repository } from './auditJobs.repository.ts'
import { buildNewJob, emptyNewJob } from '../../src/audit-shell/jobs/jobDetails.ts'
import { checkAuditViewport } from './auditShell.browser.mjs'
import { parseAuditRoute } from '../../src/audit-shell/routes.ts'
export { controls, repository }

const assert = (condition, message) => { if (!condition) throw new Error(message) }
const tick = () => new Promise((resolve) => setTimeout(resolve, 30))
async function wait(check, label) {
  const deadline = performance.now() + 10000
  while (!check()) {
    if (performance.now() > deadline) throw new Error(`Timed out: ${label}`)
    await tick()
  }
}
async function navigate(hash) {
  const requested = parseAuditRoute(hash)
  location.hash = hash
  await wait(() => {
    const actual = parseAuditRoute(location.hash)
    return (requested.page === 'dashboard' ? actual.page === 'section' && actual.jobId === requested.jobId :
      location.hash === hash) && document.activeElement?.tagName === 'H1'
  }, hash)
  await tick()
}
async function fill(name, value) {
  const input = document.querySelector(`[name="${name}"]`)
  assert(input, `Missing field: ${name}`)
  input.focus()
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, value)
  input.dispatchEvent(new Event('input', { bubbles: true }))
  await tick()
}
const submit = () => document.querySelector('form').requestSubmit()

export async function runAuditJobsFlow() {
  assert((await repository.list()).length === 0, 'Run only with the empty, isolated test database; cleanup the previous run first.')
  const passed = []
  await navigate('#/')
  await wait(() => document.querySelector('h2')?.textContent === 'No local jobs yet', 'empty list')
  checkAuditViewport()
  passed.push('Truthful empty state')
  await navigate('#/new')
  submit()
  await wait(() => document.querySelectorAll('input[aria-invalid="true"]').length === 2, 'required-field errors')
  assert((await repository.list()).length === 0, 'Invalid form created a record')
  passed.push('Required fields block persistence')

  await fill('customerName', 'Browser Test Customer A')
  await fill('addressLine1', '100 Test-Only Street')
  await fill('addressLine2', 'Unit 0')
  await fill('city', 'Example City')
  await fill('state', 'NJ')
  await fill('postalCode', '00123')
  await fill('auditDate', '2026-10-18')
  controls.createError = 'quota_exceeded'
  submit()
  await wait(() => document.querySelector('.audit-save-error'), 'save failure')
  assert((await repository.list()).length === 0, 'Failed save appeared in storage')
  assert(document.querySelector('[name="postalCode"]').value === '00123', 'Failure discarded entries')
  passed.push('Failed save is explicit and retains entries')
  controls.createError = null
  controls.holdCreate = true
  submit()
  await wait(() => controls.releaseCreate, 'held create')
  submit()
  assert((await repository.list()).length === 0, 'Save claimed persistence before transaction completion')
  assert(document.querySelector('button[type="submit"]').disabled, 'Create remains enabled while pending')
  assert(controls.creates === 2, 'Duplicate submission escaped the in-flight guard')
  controls.holdCreate = false
  controls.releaseCreate()
  await wait(() => document.querySelector('.audit-record-summary'), 'saved job A')
  const first = (await repository.list())[0]
  assert(controls.attemptIds[0] === controls.attemptIds[1], 'Retry changed the stable job ID')
  await wait(() => location.hash === `#/jobs/${first.id}/job`, 'created job default workspace')
  assert(first.property.postalCode.value === '00123' && first.customer.owners[0].name.value === 'Browser Test Customer A', 'Wrong canonical data')
  passed.push('Atomic create, stable-ID retry, duplicate-click guard, and open')

  await navigate('#/new')
  assert(document.querySelector('.audit-footer').dataset.saveState !== 'saved', 'Previous success leaked into a new unsaved form')
  await fill('customerName', 'Browser Test Customer B')
  await fill('addressLine1', '200 Test-Only Avenue')
  await navigate('#/')
  await navigate('#/new')
  assert(document.querySelector('[name="customerName"]').value === 'Browser Test Customer B', 'Navigation discarded unsaved draft')
  submit()
  await wait(() => document.querySelector('.audit-record-summary')?.textContent.includes('200 Test-Only Avenue'), 'saved job B')
  const second = (await repository.list()).find((job) => job.id !== first.id)
  assert(second.auditMetadata.auditDate.state === 'unanswered', 'Optional date was invented')
  assert(JSON.stringify(await repository.get(first.id)) === JSON.stringify(first), 'Job B changed job A')
  passed.push('A/B isolation and retained draft navigation')

  controls.getError = 'storage_failure'
  await navigate(`#/jobs/${first.id}`)
  await wait(() => document.querySelector('.audit-storage-notice'), 'open failure')
  assert(!document.querySelector('.audit-record-summary'), 'Failed open displayed stale job data')
  controls.getError = null
  document.querySelector('.audit-storage-notice button').click()
  await wait(() => document.querySelector('.audit-record-summary')?.dataset.jobId === first.id, 'open retry')
  await navigate('#/jobs/missing-test-job')
  await wait(() => document.querySelector('h2')?.textContent === 'Job not found in this browser', 'missing job')
  assert((await repository.list()).length === 2, 'Missing job was silently created')
  passed.push('Read errors, retry, missing IDs, and no stale job content')

  controls.listError = 'invalid_data'
  await navigate('#/')
  await wait(() => document.querySelector('.audit-storage-notice'), 'list failure')
  assert(!document.querySelector('.audit-empty-state'), 'List failure masqueraded as empty')
  controls.listError = null
  document.querySelector('.audit-storage-notice button').click()
  await wait(() => document.querySelectorAll('.audit-job-row').length === 2, 'list retry')
  passed.push('Corrupt/unreadable list is not hidden behind empty state')

  for (let i = 0; i < 24; i++) {
    await repository.create(buildNewJob({ ...emptyNewJob, customerName: `Isolated List Test ${i}`, addressLine1: `${300 + i} Fixture Road` }))
  }
  document.querySelector('.audit-jobs-toolbar button').click()
  await wait(() => document.querySelectorAll('.audit-job-row').length === 26, 'long list')
  const panel = document.querySelector('.audit-jobs-content')
  const headerTop = document.querySelector('.audit-header').getBoundingClientRect().top
  assert(panel.scrollHeight > panel.clientHeight, 'Long list is not internally scrollable')
  panel.scrollTop = panel.scrollHeight
  assert(panel.scrollTop > 0, 'Long list could not scroll')
  assert(document.querySelector('.audit-header').getBoundingClientRect().top === headerTop, 'Header moved with list')
  checkAuditViewport()
  passed.push('Long list scrolls internally without moving chrome')
  return { passed, firstId: first.id, secondId: second.id, count: 26 }
}
