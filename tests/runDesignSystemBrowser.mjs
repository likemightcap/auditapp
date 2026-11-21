import assert from 'node:assert/strict'
import { connectDesignBrowser, origin, delay } from './helpers/designBrowser.mjs'

const { send, evaluate, wait, click, viewport, screenshot, close, failures } = await connectDesignBrowser()
async function navigate(section) {
  await evaluate(`location.hash='#/jobs/phase8b-design-prototype/${section}'`)
  await wait(`document.querySelector('h1')?.textContent===${JSON.stringify(section === 'hvac-dhw' ? 'HVAC + DHW' : section[0].toUpperCase() + section.slice(1))}`)
  await wait(`document.querySelector('.audit-record-summary')!==null`)
}
async function assertViewport(modal = false) {
  const result = await evaluate(`(() => {
    const rect=e=>e.getBoundingClientRect(), visible=e=>{const r=rect(e);return r.width>=44&&r.height>=44&&r.left>=0&&r.right<=innerWidth+1&&r.top>=0&&r.bottom<=innerHeight+1&&e.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))};
    const panel=document.querySelector(${JSON.stringify(modal ? 'dialog[open] .audit-attic-modal-body' : '.audit-info-body')});
    const dock=document.querySelector('.audit-layout-dock'), footer=document.querySelector('.audit-workflow-footer');
    const dialog=document.querySelector('dialog[open]');
    return {size:[innerWidth,innerHeight], overflow:document.documentElement.scrollWidth>innerWidth||document.documentElement.scrollHeight>innerHeight||scrollX!==0||scrollY!==0,
      panelHeight:panel?.clientHeight, horizontalPanelOverflow:panel.scrollWidth>panel.clientWidth+1,
      actions:${modal ? "[...dialog.querySelectorAll('.audit-attic-modal-footer .audit-button,.audit-attic-modal-close')]" : "[dock,...document.querySelectorAll('.audit-workflow-footer a,.audit-info-savebar > button')]"}.every(visible),
      dockSeparate:rect(dock).right<=rect(footer).left+1,
      dialogSize:dialog?{width:rect(dialog).width/innerWidth,height:rect(dialog).height/innerHeight}:null};
  })()`)
  assert.equal(result.overflow, false, JSON.stringify(result))
  assert.equal(result.horizontalPanelOverflow, false, JSON.stringify(result))
  assert.equal(result.actions, true, JSON.stringify(result))
  assert.equal(result.dockSeparate, true, JSON.stringify(result))
  assert.ok(result.panelHeight >= 60, JSON.stringify(result))
  if (modal && result.size[0] >= 768 && result.size[1] >= 768) {
    assert.ok(result.dialogSize.width >= .9 && result.dialogSize.width <= .97, JSON.stringify(result))
    assert.ok(result.dialogSize.height >= .9 && result.dialogSize.height <= .97, JSON.stringify(result))
  }
  return result
}
try {
  await send('Runtime.enable'); await send('Page.enable')
  await viewport(1180, 820)
  await wait(`document.querySelector('.audit-shell')!==null`)
  await evaluate(`import('/tests/helpers/designSystem.fixture.ts').then(m=>m.seedDesignPrototype())`)
  await navigate('building')
  if (await evaluate(`document.querySelector('.audit-shell').dataset.sidebarCollapsed!=='true'`)) await click('.audit-sidebar-toggle')
  await click('[data-subsection="general"]')
  await wait(`document.querySelector('[data-field-id="/building/conditionedArea"] input')?.value==='1886'`)
  const screenshots = [[1180,820], [1024,768], [820,1180], [768,1024]]
  const checks = []
  for (const [width,height] of screenshots) {
    await viewport(width,height)
    await wait(`document.querySelector('[role=tablist]').getAttribute('aria-orientation')===${JSON.stringify(width >= 1024 ? 'vertical' : 'horizontal')}`)
    checks.push(await assertViewport())
    await screenshot(`building-${width}x${height}.png`)
  }
  await viewport(1180,820)
  await click('.audit-sidebar-toggle'); await delay(180)
  checks.push(await assertViewport())
  await screenshot('building-expanded-sidebar.png')
  await click('.audit-sidebar-toggle')
  const fixed = await evaluate(`(() => {const r=document.querySelector('.audit-layout-dock').getBoundingClientRect();document.querySelector('.audit-info-body').scrollTop=500;return {top:r.top,left:r.left};})()`)
  assert.deepEqual(await evaluate(`(() => {const r=document.querySelector('.audit-layout-dock').getBoundingClientRect();return {top:r.top,left:r.left};})()`), fixed)
  await click('[data-subsection="configuration"]')
  await click('.audit-workflow-step[href$="/envelope"]')
  await wait(`document.querySelector('[data-subsection="floors"]')!==null`)
  await click('[data-subsection="floors"]')
  await click('.audit-workflow-step[href$="/building"]')
  await wait(`document.querySelector('[data-subsection="configuration"][aria-selected=true]')!==null`)
  await click('[data-subsection="general"]')
  for (const [width,height] of [[1100,700],[1440,900],[390,844],[768,360],[390,360]]) {
    await viewport(width,height)
    checks.push(await assertViewport())
  }
  await viewport(1180,820)
  await click('.audit-workflow-step[href$="/hvac-dhw"]')
  await wait(`document.querySelector('[data-subsection="heating"]')!==null`)
  await click('[data-subsection="heating"]')
  await wait(`document.querySelector('.audit-mechanical-list button')!==null`)
  await click('.audit-mechanical-list button')
  await wait(`document.querySelector('dialog[open]')!==null`)
  for (const [width,height,name] of [[1180,820,'equipment-landscape.png'],[820,1180,'equipment-portrait.png']]) {
    await viewport(width,height)
    checks.push(await assertViewport(true))
    await screenshot(name)
  }
  await evaluate(`document.querySelector('dialog[open] textarea').focus()`)
  await viewport(820,360)
  checks.push(await assertViewport(true))
  assert.equal(await evaluate(`(() => {const r=document.activeElement.getBoundingClientRect(),p=document.querySelector('.audit-attic-modal-body').getBoundingClientRect();return r.top>=p.top&&r.bottom<=p.bottom;})()`), true)
  await viewport(1180,820)
  // Native dialog modality keeps Layout and the underlying workflow inert.
  await evaluate(`document.querySelector('.audit-layout-dock').focus()`)
  assert.equal(await evaluate(`document.activeElement.closest('dialog')!==null`), true)
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
  await wait(`document.querySelector('dialog[open]')===null`)
  assert.equal(await evaluate(`document.activeElement.matches('.audit-mechanical-list button')`), true)
  await click('.audit-mechanical-list button')
  await wait(`document.querySelector('dialog[open]')!==null`)
  await evaluate(`import('/tests/helpers/building.browser.ts').then(m=>m.failBuildingWrites())`)
  await evaluate(`(() => {const label=[...document.querySelectorAll('dialog label')].find(e=>e.textContent.trim()==='Manufacturer');label.querySelector('input').dataset.designManufacturer='true';label.scrollIntoView({block:'center'});})()`)
  await click('[data-design-manufacturer]')
  await evaluate(`document.querySelector('[data-design-manufacturer]').select()`)
  await send('Input.insertText', { text: 'Development-only manufacturer' })
  await click('dialog .audit-attic-modal-footer .audit-button:last-child')
  await wait(`document.querySelector('dialog [role=alert]')!==null`)
  assert.equal(await evaluate(`document.querySelector('[data-design-manufacturer]').value`), 'Development-only manufacturer')
  await evaluate(`import('/tests/helpers/building.browser.ts').then(m=>m.restoreBuildingWrites())`)
  await click('dialog .audit-attic-modal-footer .audit-button:last-child')
  await wait(`document.querySelector('dialog[open]')===null`)
  await click('[data-subsection="water"]')
  await evaluate(`location.hash='#/jobs/phase8b-design-prototype'`)
  await wait(`location.hash.endsWith('/hvac-dhw')&&document.querySelector('[data-subsection="water"][aria-selected=true]')!==null`)
  await navigate('envelope')
  await wait(`document.querySelector('[data-subsection="floors"][aria-selected=true]')!==null`)
  await navigate('building')
  await click('[data-subsection="general"]')
  assert.equal(await evaluate(`document.querySelectorAll('.audit-workflow-step').length`), 7)
  assert.equal(await evaluate(`document.querySelectorAll('[role=progressbar]').length`), 0)
  assert.match(await evaluate(`document.querySelector('.audit-workflow-footer').textContent`), /Progress not configured/)
  // The collapsed rail's My Jobs link must use the same save guard as the workflow.
  if (await evaluate(`document.querySelector('.audit-shell').dataset.sidebarCollapsed!=='true'`)) {
    await click('.audit-sidebar-toggle')
    await delay(200)
  }
  await evaluate(`import('/tests/helpers/building.browser.ts').then(m=>m.failBuildingWrites())`)
  await click('[data-field-id="/building/conditionedArea"] input')
  await evaluate(`document.querySelector('[data-field-id="/building/conditionedArea"] input').select()`)
  await send('Input.insertText', { text: '1900' })
  await click('.audit-nav-link[aria-label="My Jobs"]')
  await wait(`document.querySelector('.audit-info-savebar')?.dataset.saveState==='error'`)
  assert.equal(await evaluate('location.hash.endsWith("/building")'), true)
  assert.equal(await evaluate(`document.querySelector('[data-field-id="/building/conditionedArea"] input').value`), '1900')
  assert.match(await evaluate(`document.querySelector('.audit-local-status[role="status"]').textContent`), /Not saved/)
  await evaluate(`import('/tests/helpers/building.browser.ts').then(m=>m.restoreBuildingWrites())`)
  await click('.audit-info-savebar > button')
  await wait(`document.querySelector('.audit-info-savebar')?.dataset.saveState==='saved'`)
  await evaluate(`document.querySelector('.audit-draft-notice button')?.click()`)
  await click('.audit-layout-reset')
  await wait(`document.querySelector('[data-field-id="/building/conditionedArea"] input')?.value==='1886'`)
  await click('.audit-workflow-step[href$="/job"]')
  await wait(`document.querySelector('[data-subsection="notes"]')!==null`)
  await click('.audit-section-actions a')
  await wait(`document.querySelector('[data-subsection="notes"][aria-selected=true]')!==null`)
  await click('.audit-nav-link[aria-label="My Jobs"]')
  await wait(`document.querySelector('h1')?.textContent==='Recent Jobs'`)
  assert.equal(await evaluate(`document.querySelector('.audit-layout-dock,.audit-workflow,.audit-sidebar')===null`), true)
  await send('Page.navigate', { url: `${origin}/tests/fixtures/audit-jobs.html` })
  await wait(`document.querySelector('.audit-shell')!==null && location.pathname.includes('/tests/fixtures/')`)
  await evaluate(`import('/tests/helpers/auditJobs.repository.ts').then(async m=>{for(const job of await m.repository.list())await m.repository.delete(job.id,job.revision)})`)
  await evaluate(`location.hash='#/new'`)
  await wait(`document.querySelector('h1')?.textContent==='New Job'`)
  const jobFlow = await evaluate(`import('/tests/helpers/auditJobsFlow.browser.mjs').then(m=>m.runAuditJobsFlow())`)
  assert.deepEqual(failures, [])
  console.log(JSON.stringify({ passed: true, checks, jobFlow,
    regressions: ['native internal scrolling and hit targets', 'real near-fullscreen modal thresholds', 'modal keyboard and focus restoration',
      'neutral progress', 'remembered module/subsections', 'failed-save navigation guard and retry', 'canonical Job notes', 'uncluttered Recent Jobs'] }, null, 2))
} finally {
  await close()
}
