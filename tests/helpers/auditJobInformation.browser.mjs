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
const textbox = (id) => field(id)?.querySelector('input:not([aria-label]), input[id$="-exact"], textarea')
const selectedSection = () => document.querySelector('[role="tab"][aria-selected="true"]')?.dataset.subsection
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
  if (blur) {
    const body = document.querySelector('.audit-info-body')
    input.dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: body }))
    body.focus({ preventScroll: true })
  }
  return input
}
async function choose(select, value) {
  assert(select, `Missing select for ${value}`)
  select.value = value
  select.dispatchEvent(new Event('change', { bubbles: true }))
  await tick()
}
export async function jobSubsection(id) {
  const tab = document.querySelector(`[role="tab"][data-subsection="${id}"]`)
  assert(tab, `Missing subsection: ${id}`)
  tab.click()
  await wait(() => selectedSection() === id, 'selected subsection tab')
  await tick()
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
  for (const control of document.querySelectorAll('.audit-subsection-step, .audit-subsection-strip [aria-selected="true"], .audit-info-savebar button')) {
    if (!control.getClientRects().length) continue
    const bounds = control.getBoundingClientRect()
    assert(bounds.height >= 44 && bounds.width >= 44, 'Small editor action')
    assert(bounds.top >= shell.top && bounds.bottom <= shell.bottom && bounds.left >= shell.left && bounds.right <= shell.right, 'Stationary editor action clipped')
  }
  const strip = document.querySelector('.audit-subsection-strip')
  const active = strip.querySelector('[aria-selected="true"]').getBoundingClientRect()
  const stripBounds = strip.getBoundingClientRect()
  assert(active.left >= stripBounds.left - 1 && active.right <= stripBounds.right + 1, 'Active subsection not revealed in strip')
  assert(strip.scrollWidth <= strip.clientWidth + 1, 'Subsection tabs overflowed horizontally')
  for (const step of document.querySelectorAll('.audit-subsection-step')) {
    assert(step.getClientRects().length === 0, 'Subsection step arrows should never be shown')
  }
  for (const tab of strip.querySelectorAll('[role="tab"]')) {
    assert(tab.getBoundingClientRect().width >= 44 && tab.getBoundingClientRect().height >= 44, 'Small subsection tab')
    assert(tab.querySelector('svg') && tab.textContent.trim(), 'Subsection tab is missing icon/label')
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
  return { ...result, formHeight: body.clientHeight, subsection: selectedSection() }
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
    assert(!field('owner-0').querySelector('select, details'), 'Ordinary name has unnecessary observation controls')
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
    assert(selectedSection() === 'property', 'Subsection position lost on navigation')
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
    await choose(field('/household/bedrooms').querySelector('.audit-preset-input select'), 'custom')
    await fill('/household/bedrooms', '1.2')
    await wait(() => state() === 'invalid', 'numeric validation')
    assert((await repository.get(first)).revision === revision, 'Invalid field was saved')
    await choose(field('/household/bedrooms').querySelector('.audit-preset-input select'), 'unknown')
    await saved()
    assert((await repository.get(first)).household.bedrooms.state === 'unknown', 'Unknown was coerced')
    await choose(field('/household/bedrooms').querySelector('.audit-preset-input select'), 'preset:0')
    field('/household/hoa').querySelector('[data-value="value:false"]').click()
    await tick()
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
    field('/billAccess/availability').querySelector('[data-value="unknown"]').click()
    await tick()
    await saved()
    assert((await repository.get(first)).billAccess.availability.state === 'unknown', 'Bills Unknown became a speculative catalog code')
    await jobSubsection('concerns')
    const chips = [...document.querySelectorAll('.audit-concern-chips button')]
    assert(chips.length === 20, 'Expected 18 concerns, No concerns, and Unknown')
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

export async function runJobEntryControlChecks() {
  await openJobInformation()
  await jobSubsection('customer')
  const passed = []
  for (const [key, expected] of [['ArrowRight', 'property'], ['End', 'notes'], ['ArrowRight', 'customer'],
    ['ArrowLeft', 'notes'], ['Home', 'customer']]) {
    const tab = document.querySelector('[role="tab"][aria-selected="true"]')
    tab.focus()
    tab.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }))
    await tick()
    assert(selectedSection() === expected && document.activeElement.dataset.subsection === expected, 'Tab keyboard selection/focus lost')
    checkJobInformationViewport()
  }
  passed.push('Icon tabs, arrow keys, Home/End, roving focus, and always-visible tab access stay synchronized')

  await fill('phone-primary', '+1 2015550123 x42')
  await saved()
  assert(field('phone-primary').querySelector('.audit-input-preview')?.textContent === '+1 (201) 555-0123 ext. 42', 'Telephone formatting is not readable')
  textbox('phone-primary').focus()
  assert(textbox('phone-primary').type === 'tel' && textbox('phone-primary').inputMode === 'tel' &&
    textbox('phone-primary').autocomplete === 'tel', 'Telephone keyboard/autocomplete hints missing')
  await tick()
  assert(textbox('phone-primary').value === '+1 2015550123 x42', 'Telephone raw draft was destructively formatted')
  textbox('phone-primary').blur()
  passed.push('Telephone formatting is display-only; raw strings, country prefix, extension and keyboard hints survive')

  await jobSubsection('audit')
  assert(textbox('/auditMetadata/auditDate').type === 'date' && textbox('/auditMetadata/resultsDate').type === 'date', 'Native calendar input missing')
  await fill('/auditMetadata/auditDate', '2028-02-29')
  await fill('/auditMetadata/resultsDate', '2028-03-01')
  await saved()
  const audit = (await repository.get(dashboardFixtureIds[0])).auditMetadata
  assert(audit.auditDate.value === '2028-02-29' && audit.resultsDate.value === '2028-03-01', 'Date was shifted or not saved')
  await fill('/auditMetadata/resultsDate', '')
  await jobSubsection('household')
  await saved()
  assert((await repository.get(dashboardFixtureIds[0])).auditMetadata.resultsDate.state === 'unanswered', 'Cleared date is not unanswered')
  passed.push('Native dates save ISO day-only values and clear without timezone shifts')

  await jobSubsection('household')
  for (const [id, preset, exact] of [['occupants', '3', '8'], ['bedrooms', '0', '9'], ['bathrooms', '1.5', '4.5']]) {
    const path = `/household/${id}`
    const select = () => field(path).querySelector('.audit-preset-input select')
    await choose(select(), `preset:${preset}`)
    await saved()
    assert((await repository.get(dashboardFixtureIds[0])).household[id].value === Number(preset), 'Preset did not save an actual number')
    assert(!textbox(path), 'Exact input remained active behind preset')
    await choose(select(), 'custom')
    await wait(() => document.activeElement === textbox(path), 'Other / Exact focus')
    await fill(path, exact)
    await saved()
    await jobSubsection('customer')
    await jobSubsection('household')
    assert(select().value === 'custom' && textbox(path).value === exact, 'Exact draft/mode lost between subsections')
    await choose(select(), `preset:${preset}`)
    await saved()
    await choose(select(), 'custom')
    assert(textbox(path).value === preset, 'Hidden custom value overrode newly selected preset')
    await fill(path, '')
    await jobSubsection('customer')
    await jobSubsection('household')
    await saved()
    assert((await repository.get(dashboardFixtureIds[0])).household[id].state === 'unanswered', 'Empty numeric input invented zero')
  }
  await fill('/household/yearsOwned', '.')
  await wait(() => state() === 'invalid', 'invalid intermediate decimal')
  assert(textbox('/household/yearsOwned').value === '.', 'Intermediate numeric edit was discarded')
  await fill('/household/yearsOwned', '0.5')
  await saved()
  passed.push('Presets, Other focus, exact values, retained mode, clearing, fractional measurements and invalid drafts work')

  for (const [section, id, code] of [['household', '/household/hoa', 'value:false'], ['bills', '/billAccess/availability', 'value:partial']]) {
    await jobSubsection(section)
    const button = field(id).querySelector(`[data-value="${code}"]`)
    if (button.getAttribute('aria-pressed') !== 'true') { button.click(); await tick(); await saved() }
    button.click()
    await tick()
    await saved()
    assert(field(id).querySelectorAll('[aria-pressed="true"]').length === 0, 'Segmented choice did not clear')
    field(id).querySelector('[data-value="unknown"]').click()
    await tick()
    await saved()
    assert(field(id).querySelector('[data-value="unknown"]').getAttribute('aria-pressed') === 'true', 'Unknown choice did not select')
  }
  passed.push('Segmented controls explicitly select and clear without conflating unknown, false or unanswered')
  return { passed, viewport: checkJobInformationViewport() }
}

export async function runManagedJobChecks() {
  await openJobInformation()
  await jobSubsection('customer')
  const id = dashboardFixtureIds[0]
  const before = await repository.get(id)
  assert(document.querySelector('.audit-source-summary')?.textContent.includes('Test simulation - no live synchronization'), 'Source fixture is not explicitly labeled')
  const owner = textbox('owner-0')
  assert(owner.readOnly && !owner.disabled && !field('owner-0').querySelector('select'), 'Managed name lacks correct read-only presentation')
  assert(!textbox('phone-primary').readOnly && !textbox('phone-primary').disabled, 'Unrelated manual contact locked')
  await jobSubsection('property')
  assert(textbox('/property/addressLine1').readOnly && textbox('/property/city').readOnly, 'Authoritative property fields are editable')
  assert(!textbox('/property/postalCode').readOnly, 'All property fields were hard-coded read-only')
  await jobSubsection('notes')
  const general = textbox('/notes/general')
  const details = general.closest('details')
  if (!details.open) details.querySelector('summary').click()
  await fill('/notes/general', 'Synthetic source-mode audit observation.')
  await saved()
  const after = await repository.get(id)
  assert(JSON.stringify(before.customer) === JSON.stringify(after.customer), 'Saving notes overwrote managed customer')
  assert(JSON.stringify(before.property) === JSON.stringify(after.property), 'Saving notes overwrote managed property')
  assert(JSON.stringify(before.integrations) === JSON.stringify(after.integrations), 'Fixture fabricated external identifiers')
  assert(JSON.stringify(Object.keys(before)) === JSON.stringify(Object.keys(after)), 'Source metadata leaked into v1 record')
  assert(after.notes.general.value === 'Synthetic source-mode audit observation.', 'Unrelated observation did not save')
  await jobSubsection('customer')
  checkJobInformationViewport()
  return { managedFieldsReadOnly: true, sourceSimulationLabeled: true, unrelatedNotesSaved: true, noExternalIdsOrSchemaChanges: true }
}
