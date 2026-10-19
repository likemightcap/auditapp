export function checkAuditViewport() {
  const assert = (condition, message) => { if (!condition) throw new Error(message) }
  const root = document.documentElement
  assert(root.scrollWidth <= root.clientWidth && root.scrollHeight <= root.clientHeight, 'Document overflow')
  assert(document.body.scrollWidth <= root.clientWidth && document.body.scrollHeight <= root.clientHeight, 'Body overflow')
  assert(scrollX === 0 && scrollY === 0, 'Document moved')
  const shell = document.querySelector('.audit-shell').getBoundingClientRect()
  if (!visualViewport || visualViewport.scale === 1) {
    assert(Math.abs(shell.height - (visualViewport?.height ?? innerHeight)) <= 1, 'Shell does not match available viewport height')
    assert(Math.abs(shell.width - (visualViewport?.width ?? innerWidth)) <= 1, 'Shell does not match available viewport width')
  }
  if (innerWidth >= 768 && innerHeight >= 768 && document.querySelector('.audit-section-grid')) {
    const workspace = document.querySelector('.audit-workspace')
    assert(workspace.scrollHeight <= workspace.clientHeight, 'Tablet dashboard content requires scrolling')
  }
  for (const element of document.querySelectorAll('.audit-page-heading .audit-button, .audit-job-context .audit-button, .audit-form-actions button, .audit-menu-button')) {
    if (!element.getClientRects().length) continue
    const rect = element.getBoundingClientRect()
    assert(rect.width >= 44 && rect.height >= 44, `Small primary control: ${element.textContent}`)
    assert(rect.top >= shell.top && rect.bottom <= shell.bottom + 1 && rect.left >= shell.left && rect.right <= shell.right + 1,
      `Primary control clipped: ${element.textContent}`)
  }
  for (const input of document.querySelectorAll('input')) {
    if (input.getClientRects().length) assert(parseFloat(getComputedStyle(input).fontSize) >= 16, 'Input text is too small')
  }
  return { width: innerWidth, height: innerHeight, shellHeight: shell.height, documentScroll: [scrollX, scrollY] }
}

// Run in a browser on the Vite development origin; no browser-test dependency is required.
export async function runAuditShellChecks() {
  const results = []
  const assert = (condition, message) => {
    if (!condition) throw new Error(message)
  }
  const visible = (element) => element.getClientRects().length > 0
  const settle = async (hash, title) => {
    const deadline = performance.now() + 3000
    while (location.hash !== hash || document.activeElement?.textContent !== title) {
      if (performance.now() > deadline) throw new Error(`Navigation did not settle: ${hash}`)
      await new Promise((resolve) => setTimeout(resolve, 20))
    }
    await new Promise((resolve) => setTimeout(resolve, 30))
  }
  const checkPage = (title, activeLinks = 1) => {
    checkAuditViewport()
    assert(document.querySelector('h1')?.textContent === title, `Wrong heading: ${title}`)
    assert(document.title === `${title} | Home Audit`, `Wrong document title: ${title}`)
    assert(document.querySelectorAll('[aria-current="page"]').length ===
      (['Recent Jobs', 'New Job', 'Page not found'].includes(title) ? 0 : activeLinks), `Wrong active navigation: ${title}`)
    assert(document.documentElement.scrollWidth <= innerWidth, `Horizontal overflow: ${title}`)
    assert(document.documentElement.scrollHeight <= innerHeight, `Vertical document overflow: ${title}`)
    assert(document.body.scrollHeight <= innerHeight && scrollY === 0 && scrollX === 0, `Page scrolled: ${title}`)
    const workspace = document.querySelector('.audit-workspace')
    if (innerWidth >= 768 && innerHeight >= 768 && ['Recent Jobs', 'Job Dashboard'].includes(title)) {
      assert(workspace.scrollHeight <= workspace.clientHeight, `Tablet overview needs scrolling: ${title}`)
    }
    assert(!document.querySelector('progress'), `Unexpected completion calculation: ${title}`)
    if (title !== 'New Job') {
      assert([...document.querySelectorAll('input, textarea, select')].every((field) => !visible(field)), `Unexpected audit fields: ${title}`)
    }
    for (const element of document.querySelectorAll('a, button')) {
      if (!visible(element) || element.classList.contains('audit-skip-link')) continue
      const bounds = element.getBoundingClientRect()
      assert(bounds.width >= 44 && bounds.height >= 44, `Small touch target: ${element.textContent}`)
    }
    results.push(title)
  }
  const navigate = async (href, title) => {
    if (!document.querySelector('#audit-navigation')) {
      location.hash = href
      await settle(href, title)
      checkPage(title)
      return
    }
    const menu = document.querySelector('.audit-menu-button')
    if (menu && visible(menu) && menu.getAttribute('aria-expanded') === 'false') menu.click()
    const link = [...document.querySelectorAll('#audit-navigation a')].find((link) => link.getAttribute('href') === href)
    assert(link, `Missing navigation: ${href}`)
    const navigation = document.querySelector('#audit-navigation')
    if (innerWidth >= 768 && innerHeight >= 768) {
      assert(navigation.scrollHeight <= navigation.clientHeight, 'Tablet navigation overflow')
    }
    link.click()
    await settle(href, title)
    if (menu && visible(menu)) assert(menu.getAttribute('aria-expanded') === 'false', 'Menu did not close')
    checkPage(title)
  }

  await navigate('#/', 'Recent Jobs')
  await navigate('#/new', 'New Job')
  await navigate('#/jobs/preview', 'Job Dashboard')
  assert(document.querySelectorAll('.audit-section-card').length === 6, 'Dashboard needs six section cards')
  assert(document.querySelector('.audit-review-action')?.getAttribute('href') === '#/jobs/preview/review', 'Missing separate Review Audit action')
  for (const [section, title] of [
    ['job', 'Job'], ['building', 'Building'], ['envelope', 'Envelope'], ['hvac-dhw', 'HVAC + DHW'],
    ['testing', 'Testing'], ['layout', 'Layout'], ['review', 'Review Audit'],
  ]) {
    await navigate(`#/jobs/preview/${section}`, title)
    if (section === 'layout') {
      const mapLink = document.querySelector('a[href="./index.html"]')
      assert(mapLink?.target === '_blank' && mapLink.rel.includes('noopener'), 'Map must open separately')
      assert(document.querySelector('.audit-layout-limits')?.textContent.includes('Nothing transfers automatically'),
        'Map persistence boundary is missing')
      assert(!document.querySelector('iframe, svg.workspace'), 'Map must not be embedded')
    }
  }
  location.hash = '#/jobs/custom%2Fidentifier/building'
  await settle('#/jobs/custom%2Fidentifier/building', 'Building')
  checkPage('Building')
  assert(document.querySelector('.audit-job-context'), 'Missing persistent job context')
  assert(document.querySelector('#audit-navigation a[aria-current]')?.getAttribute('href') === '#/jobs/custom%2Fidentifier/building',
    'Navigation lost the opaque job ID')

  for (const hash of ['#/missing', '#/jobs/%/job']) {
    location.hash = hash
    await settle(hash, 'Page not found')
    checkPage('Page not found', 0)
  }
  await navigate('#/', 'Recent Jobs')
  return { viewport: `${innerWidth}x${innerHeight}`, passed: results }
}
