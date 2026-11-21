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
    await evaluate(`(() => {const e=document.querySelector(${JSON.stringify(selector)}),d=e.closest('details');if(d&&!d.open)d.open=true;})()`)
    await evaluate(`document.querySelector(${JSON.stringify(selector)}).scrollIntoView({block:'center'})`)
  }
  async function enter(id, value) {
    if (await evaluate(`document.querySelector('${field(id)} .audit-year-value')!==null && document.querySelector('${field(id)} .audit-year-mode')===null`)) {
      await reveal(`${field(id)} .audit-year-value`); await click(`${field(id)} .audit-year-value`)
    }
    if (await evaluate(`document.querySelector('${field(id)} .audit-year-mode')!==null && document.querySelector('${field(id)} input')===null`)) {
      await reveal(`${field(id)} .audit-year-mode`); await click(`${field(id)} .audit-year-mode`)
    }
    const selector = `${field(id)} input`
    await reveal(selector)
    await click(selector)
    await evaluate(`document.querySelector(${JSON.stringify(selector)}).select()`)
    await send('Input.insertText', { text: value })
    await click('.audit-info-savebar > button')
  }
  async function choose(id, value) {
    const button = `${field(id)} button[data-value="${value}"]`
    if (await evaluate(`document.querySelector(${JSON.stringify(button)})!==null`)) {
      await reveal(button); await click(button); return
    }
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
  async function tab(id) {
    await wait(`document.querySelector('[data-subsection="${id}"]')!==null`)
    await evaluate(`document.querySelector('[data-subsection="${id}"]')?.scrollIntoView({block:'nearest',inline:'nearest',behavior:'instant'})`)
    await click(`[data-subsection="${id}"]`)
    await wait(`document.querySelector('[data-subsection="${id}"][aria-selected="true"]')!==null`)
  }
  await navigate('audit.html', '.audit-shell')
  await call('seedBuildingJobs')
  await navigate('audit.html#/jobs/phase6-browser-a/building', areaInput)
  await wait(`document.querySelector(${JSON.stringify(areaInput)}).value==='1200'`)
  assert.equal(await evaluate(`document.querySelectorAll('.audit-field-observation').length`), 0)
  assert.equal(await evaluate(`document.querySelector('${field('/building/yearBuilt')} .audit-observation-menu')===null`), true)
  assert.equal(await evaluate(`document.querySelectorAll('${field('/building/yearBuilt')} button').length`), 1)
  await reveal(`${field('/building/yearBuilt')} .audit-year-value`); await click(`${field('/building/yearBuilt')} .audit-year-value`)
  await reveal(`${field('/building/yearBuilt')} [data-observation="unknown"]`)
  await click(`${field('/building/yearBuilt')} [data-observation="unknown"]`); await saved()
  assert.equal((await read()).job.building.yearBuilt.state, 'unknown')
  await reveal(`${field('/building/yearBuilt')} .audit-year-value`)
  await click(`${field('/building/yearBuilt')} .audit-year-value`)
  for (const year of [1900, 1970, 1976]) {
    await reveal(`[data-year="${year}"]`); await click(`[data-year="${year}"]`)
  }
  await saved()
  assert.equal((await read()).job.building.yearBuilt.value, 1976)
  assert.equal(await evaluate(`document.querySelector('${field('/building/yearBuilt')} input')===null`), true)
  const currentYear = await evaluate('new Date().getFullYear()')
  for (const finalYear of [1099, currentYear]) {
    await reveal(`${field('/building/yearBuilt')} .audit-year-value`); await click(`${field('/building/yearBuilt')} .audit-year-value`)
    await reveal('.audit-year-breadcrumb button:first-child'); await click('.audit-year-breadcrumb button:first-child')
    for (const year of [Math.floor(finalYear / 100) * 100, Math.floor(finalYear / 10) * 10, finalYear]) {
      await reveal(`[data-year="${year}"]`); await click(`[data-year="${year}"]`)
    }
    await saved(); assert.equal((await read()).job.building.yearBuilt.value, finalYear)
  }
  await enter('/building/yearBuilt', String(currentYear + 1))
  await wait(`document.querySelector('.audit-info-savebar').dataset.saveState==='invalid'`)
  await enter('/building/yearBuilt', '1976'); await saved()
  await reveal(`${field('/building/houseLength')} .audit-field-heading`); await click(`${field('/building/houseLength')} summary`)
  await click(`${field('/building/houseLength')} [data-observation="unknown"]`); await saved()
  assert.equal((await read()).job.building.houseLength.state, 'unknown')
  await reveal('[data-derived-field="/building/houseLength"] .audit-layout-reset')
  await click('[data-derived-field="/building/houseLength"] .audit-layout-reset'); await saved()
  assert.equal((await read()).job.building.conditionedArea.state, 'unanswered')
  await choose('/building/averageWallHeight', 'preset:9')
  await saved()
  assert.equal((await read()).job.building.averageWallHeight.value.value, 9)
  await choose('/building/averageWallHeight', 'custom')
  await enter('/building/averageWallHeight', '9.5'); await saved()
  assert.equal((await read()).job.building.averageWallHeight.value.value, 9.5)
  await choose('/household/occupants', 'preset:3'); await saved()
  await click('.audit-workflow-step[href$="/job"]')
  await tab('household')
  assert.equal(await evaluate(`document.querySelector('${field('/household/occupants')} select').value`), 'preset:3')
  await choose('/household/occupants', 'preset:4'); await saved()
  await click('.audit-workflow-step[href$="/building"]')
  await wait(`document.querySelector('.audit-building-information')!==null`)
  assert.equal(await evaluate(`document.querySelector('${field('/household/occupants')} select').value`), 'preset:4')
  await enter('/building/conditionedArea', '-1')
  await wait(`document.querySelector('${areaInput}').getAttribute('aria-invalid')==='true'`)
  await enter('/building/conditionedArea', '1245'); await saved()
  assert.equal(await evaluate(`document.querySelector('.audit-area-discrepancy').textContent.trim()`),
    'From Home Layout · 1,200 sq ft · Manual value differs by 45 sq ft')
  assert.equal(await evaluate(`document.querySelector('.audit-area-discrepancy').dataset.severity`), 'information')
  await call('changeBuildingLayout', 'phase6-browser-a', 40)
  await click('[aria-label="Open job layout"]')
  await wait(`document.querySelector('[aria-label="Layout: Saved locally. Save details"]') !== null`)
  await click('.return-btn')
  await wait(`document.querySelector('${areaInput}')?.value==='1245' && document.querySelector('.audit-layout-measurement')?.textContent.includes('1,600')`)
  assert.equal((await read()).layout.revision, 2)
  assert.doesNotMatch(await evaluate(`document.querySelector('.audit-info-body').textContent`), /Revision \d|home-layout-conditioned/)
  assert.equal((await read()).measurements.conditionedArea.effective.value.value, 1245)
  await evaluate(`document.querySelector('.audit-layout-measurement button').scrollIntoView({block:'center'})`)
  await click('.audit-layout-measurement button'); await saved()
  await wait(`document.querySelector('${areaInput}').value==='1600'`)
  assert.equal((await read()).job.building.conditionedArea.state, 'unanswered')
  await send('Page.reload')
  await wait(`document.querySelector('${areaInput}')?.value==='1600'`)
  await wait(`document.querySelector('${field('/household/occupants')} select')?.value==='preset:4'`)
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
  await click('.audit-subsection-pager [aria-label="Next subsection"]')
  await wait(`document.querySelector('[data-subsection="foundation"][aria-selected="true"]')!==null`)
  for (const [key, value] of Object.entries({ basement: '60', crawlspace: '0', slab: '40', frame_floor: '0', other: '0' })) {
    await enter(`/building/foundation/${key}`, value); await saved()
  }
  assert.equal(await evaluate(`document.querySelector('${field('/building/foundation/complete')} button')===null`), true)
  await saved()
  assert.equal(await evaluate(`document.querySelector('[data-foundation-total]').textContent`), '100')
  await enter('/building/foundation/slab', '41')
  await wait(`document.querySelector('.audit-info-savebar').dataset.saveState==='invalid'`)
  await enter('/building/foundation/slab', '40'); await saved()
  await click('[aria-label="Open job layout"]')
  await wait(`document.querySelector('.return-btn')!==null`)
  await click('.return-btn')
  await wait(`document.querySelector('[data-subsection="foundation"][aria-selected="true"]')!==null`)
  await click('.audit-subsection-pager [aria-label="Next subsection"]')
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

  const richId = 'phase6-browser-derived'
  const rich = () => call('readBuildingJob', richId)
  await navigate(`audit.html#/jobs/${richId}/building`, areaInput)
  await wait(`document.querySelector('${field('/building/houseWidth')} input')?.value==='50'`)
  assert.equal(await evaluate(`document.querySelector('${field('/building/houseLength')} input').value`), '20')
  assert.equal((await rich()).job.building.houseWidth.state, 'unanswered')
  await call('changeBuildingCeiling', richId, 8.20278833967)
  await evaluate(`window.dispatchEvent(new Event('focus'))`)
  await wait(`document.querySelector('${field('/building/averageWallHeight')} input')?.value==='8.2'`)
  await reveal(`${field('/building/averageWallHeight')} input`); await click(`${field('/building/averageWallHeight')} input`)
  await click('.audit-info-savebar > button'); await saved()
  assert.equal((await rich()).job.building.averageWallHeight.state, 'unanswered', 'Focusing a formatted Layout value created an override')
  assert.ok(Math.abs((await rich()).measurements.map.averageCeilingHeight.value - 8.20278833967) < 1e-12)
  await choose('/building/averageWallHeight', 'preset:8'); await saved()
  assert.match(await evaluate(`document.querySelector('[data-derived-field="/building/averageWallHeight"] .audit-derived-source').textContent`),
    /Home Layout average ceiling height.*8\.2 ft/)
  assert.equal(await evaluate(`document.querySelector('[data-derived-field="/building/averageWallHeight"] .audit-area-discrepancy')===null`), true)
  await choose('/building/averageWallHeight', 'custom')
  await enter('/building/averageWallHeight', '9.125'); await saved()
  assert.equal(await evaluate(`document.querySelector('${field('/building/averageWallHeight')} input').value`), '9.1')
  await reveal(`${field('/building/averageWallHeight')} input`); await click(`${field('/building/averageWallHeight')} input`)
  assert.equal(await evaluate(`document.querySelector('${field('/building/averageWallHeight')} input').value`), '9.125')
  await click('.audit-info-savebar > button'); await saved()
  assert.equal((await rich()).job.building.averageWallHeight.value.value, 9.125)
  await reveal('[data-derived-field="/building/averageWallHeight"] .audit-layout-reset')
  await click('[data-derived-field="/building/averageWallHeight"] .audit-layout-reset'); await saved()
  assert.equal((await rich()).job.building.averageWallHeight.state, 'unanswered')
  await call('changeBuildingCeiling', richId, 8)
  await evaluate(`window.dispatchEvent(new Event('focus'))`)
  await wait(`document.querySelector('[data-derived-field="/building/averageWallHeight"] [data-layout-value]')?.textContent==='8'`)
  await choose('/building/averageWallHeight', 'preset:8'); await saved()
  assert.equal((await rich()).job.building.averageWallHeight.value.value, 8, 'Confirming an automatic preset did not create an override')
  await call('changeBuildingCeiling', richId, 9)
  await evaluate(`window.dispatchEvent(new Event('focus'))`)
  await wait(`document.querySelector('[data-derived-field="/building/averageWallHeight"] .audit-derived-source')?.textContent.includes('9 ft')`)
  assert.equal((await rich()).measurements.building.averageWallHeight.effective.value.value, 8)
  await enter('/building/houseWidth', '52'); await saved()
  await segment('/building/includesBasement', 'No'); await saved()
  assert.equal((await rich()).job.building.includesBasement.value, false)
  await tab('configuration')
  await wait(`document.querySelector('${field('/building/floorAboveGarageArea')} input')?.value==='200'`)
  assert.equal(await evaluate(`document.querySelector('${field('/building/garageArea')} input').value`), '400')
  await enter('/building/garageArea', '400.123456'); await saved()
  assert.equal(await evaluate(`document.querySelector('${field('/building/garageArea')} input').value`), '400')
  assert.equal(await evaluate(`document.querySelector('[data-derived-field="/building/garageArea"] .audit-area-discrepancy')===null`), true)
  await send('Page.reload')
  await wait(`document.querySelector('.audit-building-information')!==null`)
  await tab('configuration')
  await wait(`document.querySelector('${field('/building/garageArea')} input')?.value==='400'`)
  assert.equal((await rich()).job.building.garageArea.value.value, 400.123456)
  await choose('/building/orientation', 'value:w'); await saved()
  await enter('/building/floorAboveGarageArea', '210'); await saved()
  await call('changeBuildingLayout', richId, 55, 'SECOND_FLOOR')
  await click('[aria-label="Open job layout"]')
  await wait(`document.querySelector('[aria-label="Layout: Saved locally. Save details"]')!==null`)
  await click('.return-btn')
  await wait(`document.querySelector('${field('/building/floorAboveGarageArea')} input')?.value==='210'`)
  assert.equal((await rich()).measurements.building.floorAboveGarageArea.mapCalculated.value, 300)
  await reveal('[data-derived-field="/building/floorAboveGarageArea"] .audit-layout-reset')
  await click('[data-derived-field="/building/floorAboveGarageArea"] .audit-layout-reset'); await saved()
  assert.equal((await rich()).job.building.floorAboveGarageArea.state, 'unanswered')
  await tab('general')
  assert.equal(await evaluate(`document.querySelector('${field('/building/houseWidth')} input').value`), '52')
  await reveal('[data-derived-field="/building/houseWidth"] .audit-layout-reset')
  await click('[data-derived-field="/building/houseWidth"] .audit-layout-reset'); await saved()
  assert.equal(await evaluate(`document.querySelector('${field('/building/houseWidth')} input').value`), '55')
  await tab('foundation')
  await wait(`document.querySelector('${field('/building/foundation/basement')} input')?.value==='50'`)
  assert.equal(await evaluate(`document.querySelector('[data-foundation-total]').textContent`), '100')
  assert.equal((await rich()).job.building.foundation.basement.state, 'unanswered')
  await enter('/building/foundation/basement', '60')
  await wait(`document.querySelector('.audit-info-savebar').dataset.saveState==='invalid'`)
  await enter('/building/foundation/crawlspace', '15'); await saved()
  assert.equal((await rich()).job.building.foundation.slab.state, 'unanswered')
  assert.equal(await evaluate(`document.querySelector('[data-foundation-total]').textContent`), '100')
  await navigate('audit.html#/jobs/phase6-browser-a/building', '[data-subsection="general"]')
  await tab('general')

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
            actionsVisible:[...document.querySelectorAll('.audit-info-savebar > button,.audit-workflow-footer a')].every(visible),
            panelHeight:body.clientHeight,
            smallControls:[...body.querySelectorAll('input,select,textarea')].filter(e=>e.getBoundingClientRect().height>0&&(e.getBoundingClientRect().height<44||parseFloat(getComputedStyle(e).fontSize)<16)).map(e=>e.id)};
        })()`)
        assert.equal(state.documentOverflow, false, `${width} ${height} ${section}`)
        assert.equal(state.bodyOverflow, false, `${width} ${height} ${section}`)
        assert.equal(state.tabsVisible, true); assert.equal(state.actionsVisible, true)
        assert.deepEqual(state.smallControls, []); assert.ok(state.panelHeight >= 60)
        assert.doesNotMatch(await evaluate(`document.querySelector('.audit-info-body').textContent`), /Revision \d|home-layout-conditioned|\d+\.\d{8,}/)
        assert.equal(await evaluate(`document.querySelector('.audit-derived-source details')===null`), true)
        if (section === 'general') {
          const yearButton = `${field('/building/yearBuilt')} .audit-year-value`
          await reveal(yearButton); await click(yearButton)
          assert.equal(await evaluate(`(() => {
            const body=document.querySelector('.audit-info-body');
            return body.scrollWidth<=body.clientWidth+1&&document.documentElement.scrollHeight<=innerHeight&&
              [...document.querySelectorAll('.audit-year-grid button')].every(e=>{const r=e.getBoundingClientRect();return r.width>=44&&r.height>=44&&r.right<=body.getBoundingClientRect().right});
          })()`), true, 'Expanded year picker overflowed')
          await reveal(yearButton); await click(yearButton)
        }
        if (section === 'foundation') {
          const menu = `${field('/building/foundation/basement')} .audit-observation-menu`
          await reveal(`${field('/building/foundation/basement')} .audit-field-heading`); await click(`${menu} summary`)
          assert.equal(await evaluate(`(() => {
            const r=document.querySelector('${menu} > div').getBoundingClientRect(),b=document.querySelector('.audit-info-body').getBoundingClientRect();
            return r.left>=b.left&&r.right<=b.right;
          })()`), true, 'Contextual observation menu clipped horizontally')
          await click(`${menu} summary`)
        }
        viewports.push({ width, height, collapsed, section, ...state })
      }
    }
  }
  await viewport(1024,768); await tab('general')
  if (await evaluate(`document.querySelector('.audit-shell').dataset.sidebarCollapsed==='true'`)) await click('.audit-sidebar-toggle')
  await wait(`Math.abs(parseFloat(getComputedStyle(document.querySelector('.audit-shell-body')).gridTemplateColumns)-208)<1`)
  await screenshot('phase-6b-polish-landscape.png', process.env.BUILDING_SCREENSHOTS)
  await viewport(768,1024)
  await screenshot('phase-6b-polish-portrait.png', process.env.BUILDING_SCREENSHOTS)
  await reveal(`${field('/building/yearBuilt')} .audit-year-value`); await click(`${field('/building/yearBuilt')} .audit-year-value`)
  await screenshot('phase-6b-polish-year-picker.png', process.env.BUILDING_SCREENSHOTS)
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
    'shared display rounding without precision loss', 'focus/blur does not create rounded overrides', 'exact manual precision on focus and after reload',
    'compact sources without revision details', 'neutral ceiling suggestion', 'subprecision discrepancy suppression', 'year observations inside picker',
    'hierarchical year buttons', 'no persistent state dropdowns', 'conditioned footprint dimensions and preset confirmation',
    'wall-height revision with retained override', 'compass and basement override', 'garage footprint versus floor overlap',
    'new measurement reset/revision restoration', 'automatic foundation coverage and mixed-override consistency',
    'canonical saved-layout area and current revision', 'override/reload/reminder/reset', 'two-job isolation',
    'missing layout/empty/invalid/valid zero', 'measurement read recovery', 'quota retry', 'explicit revision conflict review',
    'independent garage presence', 'conditional shared walls/pool/solar', 'known foundation 100% validation',
    'Layout return to Building subsection', 'source-owned read-only Building and shared fields',
    'fixed viewport and 44px/16px controls'] }
}
