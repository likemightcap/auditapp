import assert from 'node:assert/strict'

export async function runAtticBrowserChecks({ evaluate, wait, click, send, navigate, viewport, screenshot }) {
  const call = (name, ...args) => evaluate(`import('/tests/helpers/attic.browser.ts').then(m=>m.${name}(...${JSON.stringify(args)}))`)
  const read = () => call('atticRecord', 'phase7a-browser-a')
  const saved = () => wait(`document.querySelector('.audit-envelope-information .audit-info-savebar')?.dataset.saveState==='saved'`)
  const field = id => `[data-field-id="${id}"]`
  const reveal = selector => evaluate(`document.querySelector(${JSON.stringify(selector)}).scrollIntoView({block:'center'})`)
  const enter = async (selector, text) => {
    await reveal(selector); await click(selector)
    await evaluate(`document.querySelector(${JSON.stringify(selector)}).select()`)
    await send('Input.insertText', { text })
    await click('.audit-envelope-information .audit-info-savebar > button')
    await saved()
  }
  await navigate('audit.html', '.audit-shell')
  await call('seedAtticJobs')
  await navigate('audit.html#/jobs/phase7a-browser-a/envelope', '.audit-envelope-information')
  await wait(`document.querySelector('.audit-attic-categories button')?.textContent.includes('800')`)
  assert.equal(await evaluate(`document.querySelectorAll('.audit-subsection-strip [role="tab"]').length`), 5)
  assert.match(await evaluate(`document.querySelector('.audit-attic-area').textContent`), /Storage excluded from Flat: 100 sq ft/)
  assert.equal(await evaluate(`document.querySelector('.audit-attic-area input').value`), '800')
  assert.doesNotMatch(await evaluate(`document.querySelector('.audit-envelope-information').textContent`), /Revision \d|home-layout-metrics-and/)
  await enter(`${field('attic-FLAT-area')} input`, '825.25')
  assert.equal((await read()).measurements.settings.overrides.FLAT.value.value, 825.25)
  assert.match(await evaluate(`document.querySelector('.audit-attic-area').textContent`), /Manual value differs by 25 sq ft/)
  await call('changeAtticLayout', 'phase7a-browser-a', 40)
  await evaluate(`window.dispatchEvent(new Event('focus'))`)
  await wait(`document.querySelector('.audit-attic-area [data-layout-value]')?.textContent==='1,100'`)
  assert.equal((await read()).measurements.settings.overrides.FLAT.value.value, 825.25)
  await reveal('.audit-attic-area .audit-layout-reset'); await click('.audit-attic-area .audit-layout-reset'); await saved()
  assert.equal((await read()).measurements.settings.overrides.FLAT.state, 'unanswered')
  await reveal('.audit-attic-heading button'); await click('.audit-attic-heading button'); await saved()
  const first = (await read()).job.envelope.ceilings[0]
  assert.ok(first.id)
  await wait(`document.querySelector('${field(`ceiling-${first.id}-area`)} input')!==null`)
  await enter(`${field(`ceiling-${first.id}-area`)} input`, '600')
  await reveal(`${field(`material-${first.insulation[0].id}`)} [data-value="value:fiberglass_batt"]`)
  await click(`${field(`material-${first.insulation[0].id}`)} [data-value="value:fiberglass_batt"]`)
  await saved()
  const after = await read()
  assert.equal(after.job.envelope.ceilings[0].area.value.value, 600)
  assert.equal(after.job.envelope.ceilings[0].insulation[0].material.value, 'fiberglass_batt')
  assert.match(await evaluate(`document.querySelector('.audit-attic-coverage').textContent`), /Remaining 500 sq ft/)
  await reveal('.audit-attic-secondary summary'); await click('.audit-attic-secondary summary')
  await reveal('.audit-attic-objects input'); await click('.audit-attic-objects input'); await saved()
  assert.equal((await read()).measurements.settings.assemblyLinks.length, 1)
  await reveal('.audit-attic-card .audit-attic-remove'); await click('.audit-attic-card .audit-attic-remove'); await saved()
  assert.equal((await read()).job.envelope.ceilings.length, 0)
  assert.equal((await read()).measurements.settings.assemblyLinks.length, 0)
  await reveal('.audit-attic-heading:last-of-type button'); await click('.audit-attic-heading:last-of-type button'); await saved()
  assert.equal((await read()).job.envelope.entrances.length, 1)
  await send('Page.reload')
  await wait(`document.querySelector('.audit-envelope-information')!==null`)
  assert.equal((await read()).job.envelope.entrances.length, 1)
  await viewport(1024, 768)
  const viewports = []
  for (const [width, height] of [[1024,768],[768,1024],[1180,820],[820,1180]]) {
    await viewport(width, height)
    for (const collapsed of [false, true]) {
      if (await evaluate(`document.querySelector('.audit-shell').dataset.sidebarCollapsed!=='${collapsed}'`)) await click('.audit-sidebar-toggle')
      await wait(`Math.abs(parseFloat(getComputedStyle(document.querySelector('.audit-shell-body')).gridTemplateColumns)-${collapsed ? 68 : 208})<1`)
      const state = await evaluate(`(() => {const panel=document.querySelector('.audit-info-body');
        const tabs=[...document.querySelectorAll('.audit-subsection-strip [role="tab"]')];
        return { documentOverflow: document.documentElement.scrollWidth>innerWidth||document.documentElement.scrollHeight>innerHeight,
          panelOverflow:panel.scrollWidth>panel.clientWidth+1,
          tabsVisible:tabs.every(e=>{const r=e.getBoundingClientRect();return r.width>=44&&r.height>=44&&r.right<=innerWidth&&r.bottom<=innerHeight}),
          smallInputs:[...panel.querySelectorAll('input:not([type="checkbox"]),select,textarea')].filter(e=>e.getBoundingClientRect().height>0&&
            (e.getBoundingClientRect().height<44||parseFloat(getComputedStyle(e).fontSize)<16)).length};})()`)
      assert.deepEqual(state, { documentOverflow: false, panelOverflow: false, tabsVisible: true, smallInputs: 0 },
        `${width}x${height} collapsed=${collapsed}`)
      viewports.push({ width, height, collapsed, ...state })
    }
  }
  await viewport(1024,768)
  if (await evaluate(`document.querySelector('.audit-shell').dataset.sidebarCollapsed==='true'`)) await click('.audit-sidebar-toggle')
  await screenshot('phase-7a-attics-landscape.png', process.env.ATTIC_SCREENSHOTS)
  await viewport(768,1024)
  await screenshot('phase-7a-attics-portrait.png', process.env.ATTIC_SCREENSHOTS)
  await navigate('audit.html#/jobs/phase7a-browser-b/envelope', '.audit-envelope-information')
  await wait(`document.querySelector('.audit-attic-categories button')!==null`)
  assert.equal(await evaluate(`document.querySelector('.audit-attic-area [data-layout-value]')===null`), true)
  assert.equal((await call('atticRecord', 'phase7a-browser-b')).job.envelope.ceilings.length, 0)
  await reveal('.audit-attic-heading button'); await click('.audit-attic-heading button'); await saved()
  assert.equal((await call('atticRecord', 'phase7a-browser-b')).job.envelope.ceilings[0].atticId.state, 'unanswered')
  await reveal('.audit-attic-association select')
  await evaluate(`(() => {const e=document.querySelector('.audit-attic-association select');e.value='phase7a-browser-b-attic-1';e.dispatchEvent(new Event('change',{bubbles:true}))})()`)
  await saved()
  assert.equal((await call('atticRecord', 'phase7a-browser-b')).job.envelope.ceilings[0].atticId.value, 'phase7a-browser-b-attic-1')
  await call('cleanupAtticJobs')
  await navigate('audit.html', '.audit-shell')
  return { viewports, checks: ['mapped Flat net storage, Slope and Vault', 'manual override and reset after layout revision',
    'repeatable insulation and entrance persistence', 'mapped object association and atomic deletion', 'reload recovery',
    'job isolation and four tablet sizes, both sidebar modes'] }
}
