import assert from 'node:assert/strict'

export async function runBuildingBrowserChecks({ evaluate, wait, click, send, navigate, viewport, screenshot }) {
  const helper = '/tests/helpers/building.browser.ts'
  const call = (name, ...args) => evaluate(`import(${JSON.stringify(helper)}).then(m=>m.${name}(...${JSON.stringify(args)}))`)
  const field = id => `[data-field-id="${id}"]`
  const areaInput = `${field('/building/conditionedArea')} input`
  const read = () => call('readBuildingJob', 'phase6-browser-a')
  const saved = () => wait(`['saved','loaded'].includes(document.querySelector('.audit-info-savebar')?.dataset.saveState)`)
  async function reveal(selector) {
    await wait(`document.querySelector(${JSON.stringify(selector)})!==null`)
    await evaluate(`document.querySelector(${JSON.stringify(selector)}).scrollIntoView({block:'center'})`)
  }
  async function enter(id, value) {
    const selector = `${field(id)} input`
    await reveal(selector)
    await click(selector)
    await evaluate(`document.querySelector(${JSON.stringify(selector)}).select()`)
    await send('Input.insertText', { text: value })
    await click('.audit-info-savebar > button')
  }
  async function choose(id, value) {
    const selector = `${field(id)} select`
    await reveal(selector)
    await evaluate(`(async () => {const e=document.querySelector(${JSON.stringify(selector)});if(![...e.options].some(o=>o.value===${JSON.stringify(value)}))throw new Error('Missing option: '+${JSON.stringify(value)});e.value=${JSON.stringify(value)};e.dispatchEvent(new Event('change',{bubbles:true}));await new Promise(requestAnimationFrame);})()`)
  }
  async function segment(id, label) {
    // Buttons expose their visible text, not an additional aria-label.
    await evaluate(`(() => {const e=[...document.querySelectorAll(${JSON.stringify(`${field(id)} button`)})].find(e=>e.textContent===${JSON.stringify(label)});if(!e)throw new Error('Missing segment');e.dataset.buildingChoice='active';e.scrollIntoView({block:'center'});})()`)
    await click('[data-building-choice="active"]')
    await evaluate(`document.querySelector('[data-building-choice="active"]').removeAttribute('data-building-choice')`)
  }
  async function tab(id) { await click(`[data-subsection="${id}"]`) }
  await navigate('audit.html', '.audit-shell')
  await call('seedBuildingJobs')
  await navigate('audit.html#/jobs/phase6-browser-a/building', areaInput)
  await wait(`document.querySelector(${JSON.stringify(areaInput)}).value==='1200'`)
  assert.equal((await read()).job.building.conditionedArea.state, 'unanswered')
  await choose('/building/averageWallHeight', 'preset:9')
  await saved()
  assert.equal((await read()).job.building.averageWallHeight.value.value, 9)
  await choose('/building/averageWallHeight', 'custom')
  await enter('/building/averageWallHeight', '9.5'); await saved()
  assert.equal((await read()).job.building.averageWallHeight.value.value, 9.5)
  await choose('/household/occupants', 'preset:3'); await saved()
  await click('.audit-nav-link[href$="/job"]')
  await tab('household')
  assert.equal(await evaluate(`document.querySelector('${field('/household/occupants')} select').value`), 'preset:3')
  await choose('/household/occupants', 'preset:4'); await saved()
  await click('.audit-nav-link[href$="/building"]')
  await wait(`document.querySelector('.audit-building-information')!==null`)
  assert.equal(await evaluate(`document.querySelector('${field('/household/occupants')} select').value`), 'preset:4')
  await enter('/building/conditionedArea', '-1')
  await wait(`document.querySelector('${areaInput}').getAttribute('aria-invalid')==='true'`)
  await enter('/building/conditionedArea', '1245'); await saved()
  assert.equal(await evaluate(`document.querySelector('.audit-area-discrepancy').textContent.trim()`),
    'Your entered conditioned area differs from Home Layout by 45 sq ft.')
  assert.equal(await evaluate(`document.querySelector('.audit-area-discrepancy').dataset.severity`), 'information')
  await call('changeBuildingLayout', 'phase6-browser-a', 40)
  await click('[aria-label="Open job layout"]')
  await wait(`document.querySelector('[aria-label="Layout: Saved locally. Save details"]') !== null`)
  await click('.return-btn')
  await wait(`document.querySelector('${areaInput}')?.value==='1245' && document.querySelector('.audit-layout-measurement')?.textContent.includes('1600')`)
  await wait(`document.querySelector('.audit-layout-measurement').textContent.includes('Revision 2')`)
  assert.equal((await read()).measurements.conditionedArea.effective.value.value, 1245)
  await evaluate(`document.querySelector('.audit-layout-measurement button').scrollIntoView({block:'center'})`)
  await click('.audit-layout-measurement button'); await saved()
  await wait(`document.querySelector('${areaInput}').value==='1600'`)
  assert.equal((await read()).job.building.conditionedArea.state, 'unanswered')
  await send('Page.reload')
  await wait(`document.querySelector('${areaInput}')?.value==='1600'`)
  assert.equal(await evaluate(`document.querySelector('${field('/household/occupants')} select').value`), 'preset:4')
  for (const [id, expected, message] of [
    ['b', '800', 'From Home Layout'], ['none', '', 'No saved layout'],
    ['empty', '', 'No usable conditioned area'], ['zero', '0', 'From Home Layout'], ['invalid', '', 'needs review'],
  ]) {
    await navigate(`audit.html#/jobs/phase6-browser-${id}/building`, areaInput)
    await wait(`document.querySelector('.audit-layout-measurement')?.textContent.includes(${JSON.stringify(message)})`)
    assert.equal(await evaluate(`document.querySelector('${areaInput}').value`), expected, id)
  }
  await navigate('audit.html#/jobs/phase6-browser-a/building', areaInput)
  await enter('/building/conditionedArea', '1645'); await saved()
  await call('failBuildingMeasurements')
  await evaluate(`window.dispatchEvent(new Event('focus'))`)
  await wait(`document.querySelector('.audit-layout-measurement').textContent.includes('could not be read')`)
  assert.equal(await evaluate(`document.querySelector('${areaInput}').value`), '1645')
  await call('restoreBuildingMeasurements')
  await click('.audit-layout-measurement button')
  await wait(`document.querySelector('.audit-area-discrepancy')!==null`)
  await call('failBuildingWrites')
  await enter('/building/yearBuilt', '1980')
  await wait(`document.querySelector('.audit-info-savebar').dataset.saveState==='error'`)
  assert.equal(await evaluate(`document.querySelector('${field('/building/yearBuilt')} input').value`), '1980')
  await call('restoreBuildingWrites')
  await click('.audit-info-savebar > button'); await saved()
  await call('changeBuildingYear', 'phase6-browser-a', 1970)
  await enter('/building/yearBuilt', '1990')
  await wait(`document.querySelector('.audit-save-error')?.textContent.includes('newer version')`)
  await reveal('.audit-save-error button'); await click('.audit-save-error button')
  await wait(`document.querySelector('.audit-conflict-review')!==null`)
  await reveal('.audit-conflict-review button'); await click('.audit-conflict-review button'); await saved()
  assert.equal((await read()).job.building.yearBuilt.value, 1990)

  await tab('configuration')
  await choose('/building/homeType', 'value:attached')
  await wait(`document.querySelector('${field('/building/sharedWalls/left')}')!==null`)
  await enter('/building/sharedWalls/left', '25'); await saved()
  await choose('/building/homeType', 'value:detached'); await saved()
  assert.equal(await evaluate(`document.querySelector('${field('/building/sharedWalls/left')}')===null`), true)
  await segment('/building/garagePresent', 'Yes')
  await choose('/building/garageCapacity', 'preset:2')
  await enter('/building/garageArea', '400'); await saved()
  await segment('/building/garagePresent', 'No'); await saved()
  assert.equal(await evaluate(`document.querySelector('${field('/building/garageArea')}')===null`), true)
  assert.equal((await read()).job.building.garageArea.value.value, 400)
  await click('.audit-building-pager button:last-child')
  await wait(`document.querySelector('[data-subsection="foundation"][aria-selected="true"]')!==null`)
  for (const [key, value] of Object.entries({ basement: '60', crawlspace: '0', slab: '40', frame_floor: '0', other: '0' })) {
    await enter(`/building/foundation/${key}`, value); await saved()
  }
  await segment('/building/foundation/complete', 'Yes'); await saved()
  assert.equal(await evaluate(`document.querySelector('[data-foundation-total]').textContent`), '100')
  await enter('/building/foundation/slab', '41')
  await wait(`document.querySelector('.audit-info-savebar').dataset.saveState==='invalid'`)
  await enter('/building/foundation/slab', '40'); await saved()
  await click('[aria-label="Open job layout"]')
  await wait(`document.querySelector('.return-btn')!==null`)
  await click('.return-btn')
  await wait(`document.querySelector('[data-subsection="foundation"][aria-selected="true"]')!==null`)
  await click('.audit-building-pager button:last-child')
  await wait(`document.querySelector('[data-subsection="systems"][aria-selected="true"]')!==null`)
  await segment('/building/pool/present', 'Yes')
  await segment('/building/pool/heated', 'Yes')
  await choose('/building/pool/fuel', 'value:natural_gas'); await saved()
  await segment('/building/pool/heated', 'No'); await saved()
  assert.equal(await evaluate(`document.querySelector('${field('/building/pool/fuel')}')===null`), true)
  await segment('/building/solar/present', 'Yes')
  await enter('/building/solar/size', '6.5'); await saved()
  await segment('/building/solar/present', 'No'); await saved()
  assert.equal(await evaluate(`document.querySelector('${field('/building/solar/size')}')===null`), true)
  assert.equal((await read()).job.building.solar.size.value.value, 6.5)

  const viewports = []
  for (const [width, height] of [[1024,768],[768,1024],[1180,820],[820,1180],[390,844],[768,360],[1440,900]]) {
    await viewport(width, height)
    for (const collapsed of width > 600 ? [false, true] : [true]) {
      if (width > 600 && await evaluate(`document.querySelector('.audit-shell').dataset.sidebarCollapsed!=='${collapsed}'`)) {
        await click('.audit-sidebar-toggle')
      }
      if (width > 600) await wait(`Math.abs(parseFloat(getComputedStyle(document.querySelector('.audit-shell-body')).gridTemplateColumns)-${collapsed ? 68 : 208})<1`)
      for (const section of ['general', 'configuration', 'foundation', 'systems']) {
        await tab(section)
        const state = await evaluate(`(() => {
          const visible=e=>{const r=e.getBoundingClientRect();return r.width>=44&&r.height>=44&&r.left>=0&&r.right<=innerWidth+1&&r.top>=0&&r.bottom<=innerHeight+1};
          const body=document.querySelector('.audit-info-body');
          return {documentOverflow:document.documentElement.scrollWidth>innerWidth||document.documentElement.scrollHeight>innerHeight,
            bodyOverflow:body.scrollWidth>body.clientWidth+1,tabsVisible:[...document.querySelectorAll('[role="tab"]')].every(visible),
            actionsVisible:[...document.querySelectorAll('.audit-info-savebar button')].every(visible),
            panelHeight:body.clientHeight,
            smallControls:[...body.querySelectorAll('input,select,textarea')].filter(e=>e.getBoundingClientRect().height>0&&(e.getBoundingClientRect().height<44||parseFloat(getComputedStyle(e).fontSize)<16)).map(e=>e.id)};
        })()`)
        assert.equal(state.documentOverflow, false, `${width} ${height} ${section}`)
        assert.equal(state.bodyOverflow, false, `${width} ${height} ${section}`)
        assert.equal(state.tabsVisible, true); assert.equal(state.actionsVisible, true)
        assert.deepEqual(state.smallControls, []); assert.ok(state.panelHeight >= 60)
        viewports.push({ width, height, collapsed, section, ...state })
      }
    }
  }
  await viewport(1024,768); await tab('general')
  if (await evaluate(`document.querySelector('.audit-shell').dataset.sidebarCollapsed==='true'`)) await click('.audit-sidebar-toggle')
  await wait(`Math.abs(parseFloat(getComputedStyle(document.querySelector('.audit-shell-body')).gridTemplateColumns)-208)<1`)
  await screenshot('phase-6-building-landscape.png', process.env.BUILDING_SCREENSHOTS)
  await viewport(768,1024)
  await screenshot('phase-6-building-portrait.png', process.env.BUILDING_SCREENSHOTS)
  await call('cleanupBuildingJobs')
  await navigate('tests/fixtures/audit-jobs.html?dashboard-fixture&ownership-fixture&building-ownership-fixture#/jobs/dashboard-fixture-a/building',
    '.audit-building-information')
  await evaluate(`(async () => {
    const {repository}=await import('/tests/helpers/auditJobs.repository.ts');
    const {answered}=await import('/src/domain/audit/fields.ts');
    const job=await repository.get('dashboard-fixture-a');
    job.building.yearBuilt=answered(1985);job.building.conditionedArea=answered({kind:'exact',value:1250,unit:'sq_ft'});
    await repository.save(job);
  })()`)
  await send('Page.reload')
  await wait(`document.querySelector('${field('/building/yearBuilt')} textarea')?.value==='1985'`)
  assert.equal(await evaluate(`document.querySelector('${field('/building/conditionedArea')} textarea').readOnly`), true)
  assert.equal(await evaluate(`document.querySelector('${field('/building/conditionedArea')} textarea').value`), '1250')
  assert.equal(await evaluate(`document.querySelector('${field('/household/occupants')}').dataset.readOnly`), 'true')
  assert.match(await evaluate(`document.querySelector('.audit-source-summary').textContent`), /ServiceTitan/)
  assert.equal(await evaluate(`document.querySelector('.audit-layout-measurement').textContent.includes('Use Layout Value')`), false)
  await evaluate(`(async () => {const {repository}=await import('/tests/helpers/auditJobs.repository.ts');for(const id of ['dashboard-fixture-a','dashboard/fixture b?#']){const job=await repository.get(id);if(job)await repository.delete(id,job.revision);}})()`)
  await navigate('audit.html', '.audit-shell')
  return { viewports, checks: ['all four subsections', 'native text input and preset/exact', 'shared household both directions',
    'canonical saved-layout area and current revision', 'override/reload/reminder/reset', 'two-job isolation',
    'missing layout/empty/invalid/valid zero', 'measurement read recovery', 'quota retry', 'explicit revision conflict review',
    'independent garage presence', 'conditional shared walls/pool/solar', 'known foundation 100% validation',
    'Layout return to Building subsection', 'source-owned read-only Building and shared fields',
    'fixed viewport and 44px/16px controls'] }
}
