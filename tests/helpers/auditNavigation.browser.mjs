import { sidebarPreferenceKey } from '../../src/audit-shell/useSidebarPreference.ts'
import { checkAuditViewport } from './auditShell.browser.mjs'
import { checkDashboardViewport } from './auditDashboard.browser.mjs'

const assert = (condition, message) => { if (!condition) throw new Error(message) }
const tick = () => new Promise((resolve) => setTimeout(resolve, 30))
async function wait(check, label) {
  const deadline = performance.now() + 10000
  while (!check()) {
    if (performance.now() > deadline) throw new Error(`Timed out: ${label}`)
    await tick()
  }
}
async function navigate(hash, title) {
  location.hash = hash
  await wait(() => document.querySelector('h1')?.textContent === title && document.activeElement?.tagName === 'H1', title)
  if (hash.startsWith('#/jobs/')) await wait(() => !!document.querySelector('.audit-record-summary'), 'active job')
  await tick()
}

export async function setSidebarCollapsed(collapsed) {
  if ((document.querySelector('.audit-shell').dataset.sidebarCollapsed === 'true') !== collapsed) {
    document.querySelector('.audit-sidebar-toggle').click()
  }
  await wait(() => Math.abs(document.querySelector('.audit-sidebar').getBoundingClientRect().width -
    (collapsed ? 68 : 208)) < 0.01, 'sidebar width')
}

export async function runAuditNavigationChecks() {
  const passed = []
  for (const [hash, title] of [['#/', 'Recent Jobs'], ['#/new', 'New Job']]) {
    await navigate(hash, title)
    assert(!document.querySelector('.audit-sidebar, .audit-menu-button'), 'Application-level navigation leaked outside a job')
    const main = document.querySelector('.audit-main').getBoundingClientRect()
    const body = document.querySelector('.audit-shell-body').getBoundingClientRect()
    assert(main.left === body.left && main.width === body.width, 'Unused sidebar space on application screen')
    checkAuditViewport()
  }
  passed.push('Recent/New Job have no sidebar or menu and use full available width')
  await navigate('#/jobs/dashboard-fixture-a', 'Job Dashboard')
  const beforeId = document.querySelector('.audit-record-summary').dataset.jobId
  if (innerWidth > 600) {
    const widths = []
    await setSidebarCollapsed(true)
    for (const collapsed of [false, true]) {
      await setSidebarCollapsed(collapsed)
      checkDashboardViewport()
      const sidebar = document.querySelector('.audit-sidebar')
      assert(sidebar.scrollHeight <= sidebar.clientHeight || innerHeight < 768, 'Tablet navigation clipped')
      for (const link of sidebar.querySelectorAll('a')) {
        const rect = link.getBoundingClientRect()
        assert(rect.width >= 44 && rect.height >= 44 && link.getAttribute('aria-label'), 'Inaccessible rail destination')
        assert((getComputedStyle(link.querySelector('span')).display === 'none') === collapsed, 'Wrong label visibility')
        if (innerHeight >= 768) assert(rect.top >= sidebar.getBoundingClientRect().top &&
          rect.bottom <= sidebar.getBoundingClientRect().bottom, 'Navigation target outside panel')
      }
      widths.push(document.querySelector('.audit-main').getBoundingClientRect().width)
      assert(localStorage.getItem(sidebarPreferenceKey) === (collapsed ? 'collapsed' : 'expanded'), 'Preference not saved')
    }
    assert(Math.abs(widths[1] - widths[0] - 140) < 0.1, `Workspace did not recover sidebar width: ${widths}`)
    document.querySelector('.audit-nav-link[aria-label="Building"]').click()
    await wait(() => document.querySelector('h1')?.textContent === 'Building' &&
      document.querySelector('.audit-record-summary')?.dataset.jobId === beforeId, 'rail navigation')
    assert(document.querySelector('.audit-shell').dataset.sidebarCollapsed === 'true', 'Section change lost preference')
    assert(document.querySelector('.audit-nav-link[aria-label="Building"]').getAttribute('aria-current') === 'page', 'Active rail destination missing')
    passed.push('Expanded/68px rail, touch labels, active destination, preference and workspace resizing')
  } else {
    const before = localStorage.getItem(sidebarPreferenceKey)
    document.querySelector('.audit-menu-button').click()
    await wait(() => document.querySelector('.audit-sidebar').getClientRects().length > 0, 'phone drawer')
    assert(document.querySelector('.audit-record-summary').getClientRects().length > 0, 'Drawer hid job context')
    assert(getComputedStyle(document.querySelector('.audit-main')).display === 'none', 'Competing phone content remains focusable')
    document.querySelector('.audit-nav-link[aria-label="Building"]').click()
    await wait(() => document.querySelector('h1')?.textContent === 'Building', 'phone destination')
    assert(document.querySelector('.audit-menu-button').getAttribute('aria-expanded') === 'false', 'Phone drawer stayed open')
    assert(localStorage.getItem(sidebarPreferenceKey) === before, 'Phone drawer overwrote tablet preference')
    document.querySelector('.audit-menu-button').click()
    await tick()
    document.querySelector('.audit-shell').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await tick()
    assert(document.activeElement === document.querySelector('.audit-menu-button'), 'Escape did not restore menu focus')
    passed.push('Temporary phone navigation, preserved context, Escape and focus return')
  }
  await navigate('#/jobs/dashboard-fixture-a', 'Job Dashboard')
  checkDashboardViewport()
  return { viewport: `${innerWidth}x${innerHeight}`, passed }
}
