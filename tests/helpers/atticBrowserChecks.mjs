import assert from 'node:assert/strict'

export async function runAtticBrowserChecks({ evaluate, wait, click, send, navigate, viewport, screenshot }) {
  const call = (name, ...args) => evaluate(`import('/tests/helpers/attic.browser.ts').then(m=>m.${name}(...${JSON.stringify(args)}))`)
  const record = (id = 'phase7a-browser-a') => call('atticRecord', id)
  const saved = () => wait(`document.querySelector('.audit-envelope-information .audit-info-savebar')?.dataset.saveState==='saved'`)
  const reveal = selector => evaluate(`document.querySelector(${JSON.stringify(selector)}).scrollIntoView({block:'center'})`)
  const setText = async (selector, text) => {
    await reveal(selector)
    await click(selector)
    await evaluate(`document.querySelector(${JSON.stringify(selector)}).select()`)
    await send('Input.insertText', { text })
  }
  const modal = () => wait(`document.querySelector('.audit-attic-modal[open]')!==null`)
  const viewports = []
  await navigate('audit.html', '.audit-shell')
  await call('seedAtticJobs')
  await navigate('audit.html#/jobs/phase7a-browser-a/envelope', '.audit-envelope-information')
  await wait(`document.querySelector('.audit-attic-category-header')?.textContent.includes('1,000')`)
  assert.equal(await evaluate(`document.querySelectorAll('.audit-subsection-strip [role="tab"]').length`), 5)
  assert.equal(await evaluate(`document.querySelectorAll('.audit-attic-category').length`), 4)
  assert.match(await evaluate(`document.querySelector('.audit-attic-category').textContent`), /Storage excluded · 100 sq ft/)
  assert.match(await evaluate(`document.querySelectorAll('.audit-attic-category-header')[2].textContent`), /KNEE WALL/)

  await click('.audit-attic-entrances .audit-attic-add'); await modal()
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
  await wait(`document.querySelector('.audit-attic-modal')===null`)
  assert.equal((await record()).job.envelope.entrances.length, 0)
  await click('.audit-attic-entrances .audit-attic-add'); await modal()
  await evaluate(`(() => {const e=document.querySelector('[data-field-id="entrance-type"] select');e.value='value:hatch';e.dispatchEvent(new Event('change',{bubbles:true}))})()`)
  await setText('[data-field-id="entrance-location"] input', 'Hallway')
  await evaluate(`(() => {window.__atticPut=IDBObjectStore.prototype.put;IDBObjectStore.prototype.put=function(...args){
    if(this.name==='measurementSettings')throw new DOMException('Synthetic quota failure','QuotaExceededError');
    return window.__atticPut.apply(this,args)}})()`)
  await click('.audit-attic-modal-footer .audit-button:not(.audit-button-secondary)')
  await wait(`document.querySelector('.audit-attic-modal .audit-save-error')!==null`)
  assert.equal((await record()).job.envelope.entrances.length, 0)
  await evaluate(`(() => {IDBObjectStore.prototype.put=window.__atticPut;delete window.__atticPut})()`)
  await click('.audit-attic-modal-footer .audit-button:not(.audit-button-secondary)')
  await wait(`document.querySelector('.audit-attic-modal')===null`)
  assert.equal((await record()).job.envelope.entrances[0].location.value, 'Hallway')

  await click('.audit-attic-category-header'); await modal()
  await setText('.audit-attic-area-modal input', '825.25')
  await click('.audit-attic-area-modal .audit-attic-modal-footer .audit-button:not(.audit-button-secondary)')
  await wait(`document.querySelector('.audit-attic-area-modal')===null`)
  assert.equal((await record()).measurements.settings.overrides.FLAT.value.value, 825.25)
  await call('changeAtticLayout', 'phase7a-browser-a', 40)
  await evaluate(`window.dispatchEvent(new Event('focus'))`)
  await wait(`document.querySelector('.audit-attic-category-header')?.textContent.includes('1,300')`)
  assert.equal((await record()).measurements.settings.overrides.FLAT.value.value, 825.25)
  await click('.audit-attic-category-header'); await modal()
  await click('.audit-attic-area-modal .audit-attic-modal-footer .audit-attic-link')
  await wait(`document.querySelector('.audit-attic-area-modal')===null`)
  assert.equal((await record()).measurements.settings.overrides.FLAT.state, 'unanswered')

  await reveal('.audit-attic-category .audit-attic-add')
  await click('.audit-attic-category .audit-attic-add'); await modal()
  assert.equal(await evaluate(`document.querySelectorAll('.audit-attic-mapped-grid input').length`), 2)
  await click('.audit-attic-mapped-grid input')
  assert.equal(await evaluate(`document.querySelector('[data-field-id="area-coverage"] input').value`), '1100')
  await click('.audit-attic-mapped-grid label:last-child input')
  assert.equal(await evaluate(`document.querySelector('[data-field-id="area-coverage"] input').value`), '1300')
  await click('.audit-attic-mapped > .audit-attic-object input')
  assert.equal(await evaluate(`document.querySelectorAll('.audit-attic-mapped-grid input:checked').length`), 0)
  await click('.audit-attic-mapped > .audit-attic-object input')
  assert.equal(await evaluate(`document.querySelectorAll('.audit-attic-mapped-grid input:checked').length`), 2)
  assert.ok(await evaluate(`document.querySelector('.audit-attic-modal')!==null`), 'modal after mapped select')
  await setText('.audit-attic-association input[list="audit-attic-location-presets"]', 'Main')
  assert.ok(await evaluate(`document.querySelector('.audit-attic-modal')!==null`), 'modal after location input')
  await setText('[data-field-id="area-coverage"] input', '1250.5')
  assert.ok(await evaluate(`document.querySelector('.audit-attic-modal')!==null`), 'modal after coverage input')
  await reveal('.audit-attic-modal-body .audit-attic-thickness select')
  await click('.audit-attic-modal-body .audit-attic-thickness select')
  await evaluate(`(() => {const e=document.querySelector('.audit-attic-thickness select');e.value='exact';e.dispatchEvent(new Event('change',{bubbles:true}))})()`)
  await setText('.audit-attic-thickness input', '3.75')
  await reveal('.audit-attic-condition button:nth-child(2)')
  await click('.audit-attic-condition button:nth-child(2)')
  await viewport(768,1024)
  await screenshot('phase-7a-refinement-modal-portrait.png', process.env.ATTIC_SCREENSHOTS)
  await click('.audit-attic-modal-footer .audit-button:not(.audit-button-secondary)')
  await wait(`document.querySelector('.audit-attic-modal')===null`)
  const first = (await record()).job.envelope.ceilings[0]
  assert.equal(first.area.value.value, 1250.5)
  assert.equal(first.insulation[0].thickness.value.value, 3.75)
  assert.equal(first.insulation[0].condition.value, 'Fair')
  assert.equal((await record()).measurements.settings.assemblyLinks[0].objects.length, 2)
  assert.match(await evaluate(`document.querySelector('.audit-attic-category').textContent`), /Main|Shared mapped area/)

  await click('.audit-attic-category .audit-attic-add'); await modal()
  assert.equal(await evaluate(`document.querySelector('.audit-attic-mapped-grid input').disabled`), true)
  await click('.audit-attic-reuse input')
  await click('.audit-attic-mapped-grid input')
  await click('.audit-attic-modal-footer .audit-button:not(.audit-button-secondary)')
  await wait(`document.querySelector('.audit-attic-modal')===null`)
  assert.equal((await record()).job.envelope.ceilings.length, 2)
  assert.match(await evaluate(`document.querySelector('.audit-attic-category-coverage').textContent`), /Shared mapped area/)

  await click('.audit-attic-assembly-row + .audit-attic-assembly-row'); await modal()
  await click('.audit-attic-modal-footer .audit-attic-delete')
  await click('.audit-attic-modal-footer .audit-attic-delete')
  await wait(`document.querySelector('.audit-attic-modal')===null`)
  assert.equal((await record()).job.envelope.ceilings.length, 1)
  assert.equal((await record()).measurements.settings.assemblyLinks.length, 1)
  await reveal('.audit-attic-category:nth-child(3) .audit-attic-add')
  await click('.audit-attic-category:nth-child(3) .audit-attic-add'); await modal()
  await click('[data-field-id="knee-subtype"] [data-value="value:vertical"]')
  await click('.audit-attic-mapped-grid input')
  assert.equal(await evaluate(`document.querySelector('[data-field-id="area-coverage"] input').value`), '')
  await setText('[data-field-id="area-coverage"] input', '35.5')
  await click('.audit-attic-modal-footer .audit-button:not(.audit-button-secondary)')
  await wait(`document.querySelector('.audit-attic-modal')===null`)
  const knee = (await record()).job.envelope.ceilings.find(item => item.type.value === 'knee_wall')
  assert.equal(knee.kneeWallSubtype.value, 'vertical')
  assert.equal(knee.area.value.value, 35.5)
  assert.equal((await record()).measurements.settings.assemblyLinks.find(item => item.ceilingId === knee.id).objects[0].floorId, 'main-floor')
  assert.match(await evaluate(`document.querySelector('.audit-attic-category:nth-child(3)').textContent`), /Knee Wall — VERTICAL/)
  await click('.audit-attic-category:nth-child(3) .audit-attic-category-header'); await modal()
  await setText('.audit-attic-area-modal input', '45.2')
  await click('.audit-attic-area-modal .audit-attic-modal-footer .audit-button:not(.audit-button-secondary)')
  await wait(`document.querySelector('.audit-attic-area-modal')===null`)
  assert.equal((await record()).measurements.settings.overrides['KNEE WALL'].value.value, 45.2)
  await send('Page.reload')
  await wait(`document.querySelector('.audit-attic-assembly-row')!==null`)
  assert.equal((await record()).job.envelope.ceilings[0].id, first.id)

  for (const [width, height] of [[1024,768],[768,1024],[1180,820],[820,1180]]) {
    await viewport(width, height)
    for (const collapsed of [false, true]) {
      if (await evaluate(`document.querySelector('.audit-shell').dataset.sidebarCollapsed!=='${collapsed}'`)) await click('.audit-sidebar-toggle')
      await evaluate(`import('/tests/helpers/subsectionChecks.browser.mjs').then(m=>m.checkSubsectionAccess())`)
      const state = await evaluate(`(() => {const panel=document.querySelector('.audit-info-body');
        const tabs=[...document.querySelectorAll('.audit-subsection-strip [role="tab"][aria-selected="true"]')];
        return { documentOverflow: document.documentElement.scrollWidth>innerWidth||document.documentElement.scrollHeight>innerHeight,
          panelOverflow:panel.scrollWidth>panel.clientWidth+1,
          tabsVisible:tabs.every(e=>{const r=e.getBoundingClientRect();return r.width>=44&&r.height>=44&&r.right<=innerWidth&&r.bottom<=innerHeight})};})()`)
      assert.deepEqual(state, { documentOverflow: false, panelOverflow: false, tabsVisible: true },
        `${width}x${height} collapsed=${collapsed}`)
      await reveal('.audit-attic-assembly-row')
      await click('.audit-attic-assembly-row'); await modal()
      await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 })
      await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 })
      const dialogState = await evaluate(`(() => {const d=document.querySelector('.audit-attic-modal'),
        r=d.getBoundingClientRect(), bad=[...d.querySelectorAll('input:not([type="checkbox"]),select,textarea')]
          .filter(e=>e.getBoundingClientRect().height>0&&(e.getBoundingClientRect().height<44||
            parseFloat(getComputedStyle(e).fontSize)<16));
        return {fits:r.left>=0&&r.top>=0&&r.right<=innerWidth&&r.bottom<=innerHeight,
          scroll:d.scrollWidth<=d.clientWidth+1, focused:d.contains(document.activeElement),
          pageOverflow:document.documentElement.scrollWidth>innerWidth||document.documentElement.scrollHeight>innerHeight,
          badInputs:bad.length}})()`)
      assert.deepEqual(dialogState, { fits: true, scroll: true, focused: true, pageOverflow: false, badInputs: 0 },
        `${width}x${height} modal`)
      if (width === 1024 && !collapsed) await screenshot('phase-7a-refinement-modal-landscape.png', process.env.ATTIC_SCREENSHOTS)
      await click('.audit-attic-modal-footer .audit-button-secondary')
      viewports.push({ width, height, collapsed, ...state, modal: dialogState })
    }
  }
  await viewport(1024,768)
  if (await evaluate(`document.querySelector('.audit-shell').dataset.sidebarCollapsed==='true'`)) await click('.audit-sidebar-toggle')
  await screenshot('phase-7a-refinement-landscape.png', process.env.ATTIC_SCREENSHOTS)
  await viewport(768,1024)
  await screenshot('phase-7a-refinement-portrait.png', process.env.ATTIC_SCREENSHOTS)

  await navigate('audit.html#/jobs/phase7a-browser-b/envelope', '.audit-envelope-information')
  await wait(`document.querySelector('.audit-attic-category-header')!==null`)
  assert.equal(await evaluate(`document.querySelector('.audit-attic-category-header').textContent.includes('From Home Layout')`), false)
  assert.equal((await call('atticRecord', 'phase7a-browser-b')).job.envelope.ceilings.length, 0)
  await reveal('.audit-attic-category .audit-attic-add')
  await click('.audit-attic-category .audit-attic-add'); await modal()
  await evaluate(`(() => {const e=document.querySelector('.audit-attic-association select');e.value='phase7a-browser-b-attic-1';e.dispatchEvent(new Event('change',{bubbles:true}))})()`)
  await click('.audit-attic-modal-footer .audit-button:not(.audit-button-secondary)')
  await wait(`document.querySelector('.audit-attic-modal')===null`)
  assert.equal((await call('atticRecord', 'phase7a-browser-b')).job.envelope.ceilings[0].atticId.value, 'phase7a-browser-b-attic-1')
  await call('cleanupAtticJobs')
  await navigate('audit.html', '.audit-shell')
  return { viewports, checks: ['modal create/cancel/edit/delete and reload', 'mapped union/total, used and intentional reuse',
    'fractional thickness, condition and manual coverage', 'Knee Wall on regular floor', 'job isolation and four tablet sizes'] }
}
