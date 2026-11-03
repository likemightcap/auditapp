import { controls, repository } from './auditJobs.repository.ts'
import { seedDashboardFixtures, dashboardFixtureIds } from './auditDashboard.fixtures.ts'
import { workspaceHref } from '../../src/audit-shell/routes.ts'
import { applyEdits } from '../../src/audit-shell/job-info/fields.ts'
import { checkAuditViewport } from './auditShell.browser.mjs'

const assert = (condition, message) => { if (!condition) throw new Error(message) }
const tick = () => new Promise((resolve) => setTimeout(resolve, 30))
async function wait(check, label) {
  const deadline = performance.now() + 10000
  while (!await check()) {
    if (performance.now() > deadline) throw new Error(`Timed out: ${label}`)
    await tick()
  }
}
const field = (id) => document.querySelector(`[data-field-id="${id}"]`)
const textbox = (id) => field(id)?.querySelector('input:not([aria-label]), textarea')
const state = () => document.querySelector('.audit-info-savebar')?.dataset.saveState
const saved = () => wait(() => state() === 'saved', 'committed save')
const valueCell = (input) => ({ state: 'answered', input, reason: '' })
async function fill(id, value, blur = true) {
  const input = textbox(id)
  assert(input, `Missing input: ${id}`)
  input.focus()
  const prototype = input.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
  Object.getOwnPropertyDescriptor(prototype, 'value').set.call(input, value)
  input.dispatchEvent(new Event('input', { bubbles: true }))
  await tick()
  if (blur) input.blur()
  return input
}
async function choose(select, value) {
  assert(select, `Missing select for ${value}`)
  select.value = value
  select.dispatchEvent(new Event('change', { bubbles: true }))
  await tick()
}
export async function jobSubsection(id) {
  await choose(document.querySelector('#job-subsection'), id)
}
export async function openJobInformation(id = dashboardFixtureIds[0]) {
  location.hash = workspaceHref(id, 'job')
  await wait(() => document.querySelector('.audit-job-information')?.dataset.jobId === id &&
    document.querySelector('.audit-record-summary')?.dataset.jobId === id, 'job editor')
  await tick()
}

export function checkJobInformationViewport() {
  const result = checkAuditViewport()
  const body = document.querySelector('.audit-info-body')
  const shell = document.querySelector('.audit-shell').getBoundingClientRect()
  assert(body.clientHeight >= 44, 'No usable form viewport')
  assert(body.scrollWidth <= body.clientWidth, 'Horizontal form overflow')
  for (const control of document.querySelectorAll('.audit-info-toolbar select, .audit-info-toolbar button, .audit-info-savebar button')) {
    if (!control.getClientRects().length) continue
    const bounds = control.getBoundingClientRect()
    assert(bounds.height >= 44 && bounds.width >= 44, 'Small editor action')
    assert(bounds.top >= shell.top && bounds.bottom <= shell.bottom && bounds.left >= shell.left && bounds.right <= shell.right, 'Stationary editor action clipped')
  }
  for (const control of body.querySelectorAll('input, textarea, select, button, summary')) {
    if (!control.getClientRects().length) continue
    const bounds = control.getBoundingClientRect()
    assert(bounds.height >= 44 && bounds.width >= 44, `Small form control: ${control.outerHTML.slice(0, 160)}`)
    if (control.matches('input, textarea, select')) assert(parseFloat(getComputedStyle(control).fontSize) >= 16, 'Form input text too small')
    assert(bounds.left >= body.getBoundingClientRect().left && bounds.right <= body.getBoundingClientRect().right, 'Control overflows form horizontally')
  }
  const headerTop = document.querySelector('.audit-header').getBoundingClientRect().top
  body.scrollTop = body.scrollHeight
  assert(document.querySelector('.audit-header').getBoundingClientRect().top === headerTop && scrollY === 0, 'Form moved document/header')
  body.scrollTop = 0
  return { ...result, formHeight: body.clientHeight, subsection: document.querySelector('#job-subsection').value }
}

export async function runJobKeyboardCheck() {
  await openJobInformation()
  await jobSubsection('customer')
  const viewport = visualViewport
  try {
    Object.defineProperties(viewport, {
      height: { configurable: true, value: 360 }, offsetTop: { configurable: true, value: 42 },
    })
    viewport.dispatchEvent(new Event('resize'))
    await tick()
    const input = textbox('email-alternate')
    input.focus()
    const result = checkJobInformationViewport()
    viewport.dispatchEvent(new Event('resize'))
    const fieldBounds = input.getBoundingClientRect()
    const body = document.querySelector('.audit-info-body').getBoundingClientRect()
    assert(fieldBounds.top >= body.top && fieldBounds.bottom <= body.bottom, 'Focused field obscured by keyboard')
    return { ...result, focusedFieldVisible: true, shellTop: document.querySelector('.audit-shell').getBoundingClientRect().top }
  } finally {
    delete viewport.height
    delete viewport.offsetTop
    viewport.dispatchEvent(new Event('resize'))
    document.activeElement?.blur()
  }
}

export async function runJobInformationChecks() {
  await seedDashboardFixtures(repository)
  const [first, second] = dashboardFixtureIds
  const original = await repository.get(first)
  const passed = []
  try {
    await openJobInformation(first)
    await jobSubsection('customer')
    assert(textbox('owner-0').value === original.customer.owners[0].name.value, 'New Job customer did not prepopulate')
    await jobSubsection('property')
    assert(textbox('/property/addressLine1').value === original.property.addressLine1.value, 'New Job property did not prepopulate')
    await jobSubsection('audit')
    assert(textbox('/auditMetadata/auditDate').value === original.auditMetadata.auditDate.value, 'New Job date did not prepopulate')
    passed.push('Canonical New Job customer/property/date prepopulate')

    await jobSubsection('customer')
    controls.holdSave = true
    controls.releaseSave = null
    await fill('owner-0', 'First pending owner')
    await wait(() => !!controls.releaseSave && state() === 'saving', 'held save')
    const input = await fill('owner-0', 'Phase 5 Sample Customer', false)
    input.setSelectionRange(7, 7)
    controls.holdSave = false
    controls.releaseSave()
    await wait(async () => (await repository.get(first)).customer.owners[0].name.value === 'First pending owner', 'first commit')
    assert(textbox('owner-0') === input && input.value === 'Phase 5 Sample Customer' && input.selectionStart === 7, 'Save replaced typing/cursor')
    input.blur()
    await saved()
    assert(document.querySelector('.audit-record-summary').textContent.includes('Phase 5 Sample Customer'), 'Header did not update after save')
    passed.push('Serialized autosave preserves focused DOM, newer keystrokes and cursor; header uses committed values')

    await jobSubsection('property')
    await fill('/property/addressLine1', '50 Demonstration Lane')
    await saved()
    location.hash = '#/'
    await wait(() => !!document.querySelector('.audit-job-list'), 'Recent Jobs')
    await wait(() => document.querySelector('.audit-job-list').textContent.includes('50 Demonstration Lane') &&
      document.querySelector('.audit-job-list').textContent.includes('Phase 5 Sample Customer'), 'updated Recent Jobs')
    await openJobInformation(first)
    assert(document.querySelector('#job-subsection').value === 'property', 'Subsection position lost on navigation')
    passed.push('Same record updates Recent Jobs; subsection and saved information return')

    await jobSubsection('customer')
    controls.saveError = 'quota_exceeded'
    await fill('phone-primary', '555-0150')
    await wait(() => state() === 'error', 'save error')
    await openJobInformation(second)
    await jobSubsection('customer')
    assert(textbox('owner-0').value === 'Sample Customer B', 'First job draft leaked into second job')
    assert(document.querySelector('.audit-draft-notice'), 'Hidden failed draft had no warning')
    await openJobInformation(first)
    assert(textbox('phone-primary').value === '555-0150', 'Failed draft was lost')
    controls.saveError = null
    document.querySelector('.audit-info-savebar button').click()
    await saved()
    assert((await repository.get(second)).customer.contacts.length === 0, 'Save affected a different job')
    passed.push('Storage failure survives job switching, shows pending-draft warning, and retries without leakage')

    await jobSubsection('household')
    const revision = (await repository.get(first)).revision
    await fill('/household/bedrooms', '1.2')
    await wait(() => state() === 'invalid', 'numeric validation')
    assert((await repository.get(first)).revision === revision, 'Invalid field was saved')
    await choose(field('/household/bedrooms').querySelector('.audit-answer-tools select'), 'unknown')
    await saved()
    assert((await repository.get(first)).household.bedrooms.state === 'unknown', 'Unknown was coerced')
    await choose(field('/household/bedrooms').querySelector('.audit-answer-tools select'), 'answered')
    await fill('/household/bedrooms', '0')
    await choose(field('/household/hoa').querySelector('select'), 'value:false')
    await saved()
    const household = (await repository.get(first)).household
    assert(household.bedrooms.value === 0 && household.hoa.value === false, 'Zero/false were lost')
    passed.push('Validation blocks invalid numbers; Unknown, zero and false retain distinct states')

    await jobSubsection('program')
    await choose(field('/program/code').querySelector('select'), 'value:other')
    await fill('/program/otherDescription', 'Demonstration program')
    await saved()
    await choose(field('/program/code').querySelector('select'), 'value:private')
    await saved()
    assert(!field('/program/otherDescription'), 'Other description remains unnecessarily expanded')
    assert((await repository.get(first)).program.otherDescription.value === 'Demonstration program', 'Hidden description was erased')
    await jobSubsection('bills')
    await choose(field('/billAccess/availability').querySelector('select'), 'unknown')
    await saved()
    assert((await repository.get(first)).billAccess.availability.state === 'unknown', 'Bills Unknown became a speculative catalog code')
    await jobSubsection('concerns')
    const chips = [...document.querySelectorAll('.audit-concern-chips button')]
    assert(chips.length === 18, 'Missing concern options')
    chips.find((button) => button.textContent === 'Other').click()
    await saved()
    const notesAction = [...document.querySelectorAll('.audit-info-body button')].find((button) => button.textContent === 'Add detail in customer notes')
    notesAction.click()
    await tick()
    assert(textbox('/notes/general').getClientRects().length, 'Relevant optional notes did not open')
    await fill('/notes/general', 'Example customer concern details.')
    await saved()
    passed.push('Other program retains hidden values; bill states and 18 concern chips work; relevant notes expand')

    await jobSubsection('customer')
    const latest = applyEdits(await repository.get(first), {
      'owner-0': valueCell('Remote customer edit'), '/property/city': valueCell('Preserved Remote City'),
    }, (slot) => `browser-${slot}`).job
    await repository.save(latest)
    await fill('owner-0', 'Phase 5 Reviewed Customer')
    await wait(() => state() === 'error' && !!document.querySelector('.audit-save-error button'), 'revision conflict')
    assert(document.querySelector('.audit-info-savebar button').disabled, 'Conflict allowed blind retry')
    document.querySelector('.audit-save-error button').click()
    await wait(() => !!document.querySelector('.audit-conflict-review'), 'review latest')
    assert(document.querySelector('.audit-conflict-review').textContent.includes('Remote customer edit'), 'Latest value missing from review')
    document.querySelector('.audit-conflict-review button').click()
    await saved()
    const merged = await repository.get(first)
    assert(merged.customer.owners[0].name.value === 'Phase 5 Reviewed Customer' && merged.property.city.value === 'Preserved Remote City', 'Explicit patch discarded unrelated latest data')
    passed.push('Conflict blocks automatic overwrite; explicit reviewed patch preserves unrelated latest data')
    checkJobInformationViewport()
    return { viewport: `${innerWidth}x${innerHeight}`, passed, savedJobId: first }
  } finally {
    controls.saveError = null
    controls.holdSave = false
    controls.releaseSave?.()
  }
}
