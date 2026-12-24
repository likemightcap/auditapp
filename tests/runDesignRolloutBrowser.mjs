import assert from 'node:assert/strict'
import { connectDesignBrowser, delay } from './helpers/designBrowser.mjs'

const { send, evaluate, wait, click, viewport, screenshot, close, failures } = await connectDesignBrowser()
const jobId = 'phase8b-rollout-prototype'
const tablets = [[1180, 820], [1024, 768], [820, 1180], [768, 1024]]
const modules = {
  job: ['customer', 'property', 'audit', 'bills', 'household', 'concerns'],
  building: ['general', 'configuration', 'foundation', 'systems'],
  envelope: ['attics', 'walls', 'openings', 'floors', 'foundations'],
  'hvac-dhw': ['zones', 'water'],
  testing: ['safety', 'blower', 'caz', 'duct', 'ventilation'],
}
const checks = []
async function navigate(section) {
  await evaluate(`location.hash=${JSON.stringify(section === 'recent' ? '#/' : section === 'new' ? '#/new' : `#/jobs/${jobId}/${section}`)}`)
  await wait(modules[section] ? `document.querySelector('[data-subsection="${modules[section][0]}"]')!==null` :
    `document.querySelector('h1')?.textContent===${JSON.stringify(section === 'recent' ? 'Recent Jobs' : section === 'new' ? 'New Job' : section === 'review' ? 'Review Audit' : section[0].toUpperCase() + section.slice(1))}`)
  await delay(70)
}
async function reveal(selector) {
  await evaluate(`document.querySelector(${JSON.stringify(selector)}).scrollIntoView({block:'nearest',inline:'nearest',behavior:'instant'})`)
}
async function tab(id) {
  await reveal(`[data-subsection="${id}"]`)
  await click(`[data-subsection="${id}"]`)
  await wait(`document.querySelector('[data-subsection="${id}"][aria-selected="true"]')!==null`)
}
async function key(key, code) {
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key, code: key, windowsVirtualKeyCode: code,
    ...(key === 'Enter' ? { text: '\r', unmodifiedText: '\r' } : {}) })
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key, code: key, windowsVirtualKeyCode: code })
}
async function checkScreen(section, modal = false) {
  const result = await evaluate(`(() => {
    const dialog=document.querySelector('dialog[open]');
    const panel=dialog?.querySelector('.audit-attic-modal-body') ?? document.querySelector('.audit-attachment-panel,.audit-info-body,.audit-new-job:not([hidden]) .audit-form-body,.audit-jobs-content') ?? document.querySelector('.audit-workspace');
    const rect=e=>e.getBoundingClientRect();
    const visible=e=>{const r=rect(e);return r.width>=44&&r.height>=44&&r.left>=0&&r.right<=innerWidth+1&&r.top>=0&&r.bottom<=innerHeight+1&&e.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))};
    const actions=dialog ? [...dialog.querySelectorAll('.audit-attic-modal-close,.audit-attic-modal-footer button')].filter(e=>!e.disabled) :
      [...document.querySelectorAll('.audit-workflow-step,.audit-workflow-footer a,.audit-layout-dock,.audit-info-savebar > button,.audit-new-job:not([hidden]) .audit-form-actions button')].filter(e=>!e.disabled)
        .concat([...document.querySelectorAll('.audit-subsection-pager button,.audit-section-actions .audit-button')].filter(e=>e.getClientRects().length));
    const dock=document.querySelector('.audit-layout-dock'),footer=document.querySelector('.audit-workflow-footer');
    const inputs=[...panel.querySelectorAll('input:not([type="checkbox"]):not([type="radio"]),select,textarea')];
    return {section:${JSON.stringify(section)},size:[innerWidth,innerHeight],modal:${modal},
      documentFits:document.documentElement.scrollWidth<=innerWidth&&document.documentElement.scrollHeight<=innerHeight&&scrollX===0&&scrollY===0,
      contentFits:panel.scrollWidth<=panel.clientWidth+1,panelHeight:panel.clientHeight,
      controlsFit:actions.every(visible),
      inputSizes:inputs.filter(e=>rect(e).height>0).every(e=>rect(e).height>=44&&parseFloat(getComputedStyle(e).fontSize)>=16),
      // Layout shares the footer with the section steps and never covers them.
      dockSeparate:!dock||[...footer.querySelectorAll('a')].filter(a=>a!==dock).every(a=>rect(a).left>=rect(dock).right||rect(a).top>=rect(dock).bottom),
      modalSize:dialog?[rect(dialog).width/innerWidth,rect(dialog).height/innerHeight]:null};
  })()`)
  for (const field of ['documentFits', 'contentFits', 'controlsFit', 'inputSizes', 'dockSeparate'])
    assert.equal(result[field], true, `${field}: ${JSON.stringify(result)}`)
  assert.ok(result.panelHeight >= 60, JSON.stringify(result))
  if (modal && result.size[1] >= 768) for (const ratio of result.modalSize)
    assert.ok(ratio >= .9 && ratio <= .97, JSON.stringify(result))
  checks.push(result)
}
async function openEditor(text, inline = false) {
  await evaluate(`(() => {
    document.querySelector('[data-rollout-open]')?.removeAttribute('data-rollout-open');
    const button=[...document.querySelectorAll('.audit-info-body button')].find(e=>e.textContent.toLowerCase().includes(${JSON.stringify(text)}));
    if(!button)throw new Error('Missing editor action: '+${JSON.stringify(text)});
    button.dataset.rolloutOpen='true'; button.scrollIntoView({block:'center',behavior:'instant'});
  })()`)
  await click('[data-rollout-open]')
  await wait(`document.querySelector('${inline ? card : 'dialog[open]'}')!==null`)
}
const card = '.audit-record-card[data-open="true"]'
const press = async (text) => {
  await evaluate(`(() => {
    document.querySelector('[data-rollout-press]')?.removeAttribute('data-rollout-press');
    const button=[...document.querySelectorAll('${card} footer button')].find(e=>e.textContent.trim()===${JSON.stringify(text)});
    if(!button)throw new Error('Missing card action: '+${JSON.stringify(text)});
    button.dataset.rolloutPress='true'; button.scrollIntoView({block:'center',behavior:'instant'});
  })()`)
  await click('[data-rollout-press]')
  await wait(`document.querySelector('${card}')===null`)
}
// Entry stays in the page: the card must fit every tablet, keep the typed field above a keyboard,
// leave nothing behind on Cancel, and save its first real entry.
async function checkInlineEditor(action, subsection, collection) {
  const before = recordCount(await readJob(), collection)
  await openEditor(action, true)
  for (const [width, height] of tablets) { await viewport(width, height); await checkScreen(action) }
  await viewport(1180, 820)
  const entry = `[...document.querySelectorAll('${card} .audit-record-body input:not([type=checkbox]):not([type=radio])')].find(e=>e.getClientRects().length)`
  await evaluate(`${entry}?.focus()`)
  await viewport(1180, 400); await checkScreen(`${action}/keyboard`)
  assert.equal(await evaluate(`(() => { const field=${entry}; if(!field)return true;
    const r=field.getBoundingClientRect(), p=document.querySelector('.audit-info-body').getBoundingClientRect();
    return document.activeElement===field&&r.top>=p.top-1&&r.bottom<=p.bottom+1 })()`), true, `${action}: keyboard covers the field`)
  await viewport(1180, 820); await press('Cancel')
  assert.equal(recordCount(await readJob(), collection), before, `Cancel saved ${collection}`)
  await openEditor(action, true)
  await evaluate(`(() => { const field=[...document.querySelectorAll('${card} .audit-record-body :is(input[inputmode=decimal],input[inputmode=numeric],input[type=number])')].find(e=>e.getClientRects().length);
    if(!field){document.querySelector('${card} .audit-record-body button[aria-pressed]').click();return}
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(field,'5');
    field.dispatchEvent(new Event('input',{bubbles:true})) })()`)
  await delay(80); await press('Done')
  await wait(`(async()=>{const {IndexedDbAuditRepository}=await import('/src/repositories/IndexedDbAuditRepository.ts');const r=new IndexedDbAuditRepository();try{const j=await r.get('${jobId}');return ${JSON.stringify(collection.split('.'))}.reduce((o,k)=>o[k],j).length===${before + 1}}finally{r.close()}})()`)
  await send('Page.reload')
  await wait(`document.querySelector('[data-subsection="${subsection}"][aria-selected=true]')!==null`)
  assert.equal(recordCount(await readJob(), collection), before + 1, `Reload lost ${collection}`)
}
const readJob = () => evaluate(`(async()=>{const {IndexedDbAuditRepository}=await import('/src/repositories/IndexedDbAuditRepository.ts');const r=new IndexedDbAuditRepository();try{return await r.get('${jobId}')}finally{r.close()}})()`)
const recordCount = (job, collection) => collection.startsWith('envelope.')
  ? job.envelope[collection.split('.')[1]].length : job[collection].length
try {
  await send('Runtime.enable'); await send('Page.enable')
  await viewport(1180, 820)
  await wait(`document.querySelector('.audit-shell')!==null`)
  await evaluate(`(async()=>{const {IndexedDbAuditRepository}=await import('/src/repositories/IndexedDbAuditRepository.ts');const r=new IndexedDbAuditRepository();try{const job=await r.get('${jobId}');if(job)await r.delete(job.id,job.revision)}finally{r.close()}})()`)
  await evaluate(`import('/tests/helpers/designSystem.fixture.ts').then(m=>m.seedDesignPrototype(m.rolloutJobId))`)
  await navigate('building')
  const geometry = await evaluate(`(() => {
    const links=[...document.querySelectorAll('.audit-workflow-step')];
    return links.map((link,index)=>{
      const r=link.getBoundingClientRect(),style=getComputedStyle(link);
      return {height:r.height,rectangular:style.clipPath==='none',
        noDecoration:['::before','::after'].every(p=>['none','normal'].includes(getComputedStyle(link,p).content)),
        tipHit:index===links.length-1||link.contains(document.elementFromPoint(r.right-4,r.y+r.height/2))};
    });
  })()`)
  assert.equal(new Set(geometry.map(item => item.height)).size, 1, 'Unequal section tab heights')
  assert.ok(geometry.every(item => item.rectangular && item.noDecoration && item.tipHit), JSON.stringify(geometry))
  await evaluate(`document.querySelector('.audit-workflow-step').focus()`)
  await key('Tab', 9)
  assert.equal(await evaluate(`document.activeElement.matches('.audit-workflow-step[href$="/building"]:focus-visible') &&
    getComputedStyle(document.activeElement).boxShadow!=='none'`), true, 'Workflow keyboard focus must remain visible')
  for (const [section, assessmentTabs] of Object.entries(modules)) {
    const subsections = [...assessmentTabs, 'photos']
    await navigate(section)
    for (const [width, height] of [...tablets, [768, 360], [390, 360]]) {
      await viewport(width, height)
      for (const collapsed of width > 600 ? [false, true] : [true]) {
        if (width > 600 && await evaluate(`document.querySelector('.audit-shell').dataset.sidebarCollapsed!=='${collapsed}'`)) {
          await click('.audit-sidebar-toggle'); await delay(180)
        }
        assert.equal(await evaluate(`import('/tests/helpers/subsectionChecks.browser.mjs').then(m=>m.checkSubsectionAccess())`), true)
        for (const subsection of subsections) {
          await tab(subsection)
          await checkScreen(`${section}/${subsection}`)
        }
        if (height >= 768) {
          const photos = await evaluate(`(() => {
            const buttons=selector=>[...document.querySelectorAll(selector)];
            const section=buttons('.audit-section-actions .audit-button');
            return {section:section.map(e=>e.innerText.trim()),
              noToolbar:!document.querySelector('.audit-property-toolbar'),
              photoActionsReady:section.slice(0,2).every(e=>e.getClientRects().length&&!e.disabled),
              icons:section.map(e=>e.querySelector('path')?.getAttribute('d'))};
          })()`)
          assert.deepEqual(photos.section, ['Take photo', 'Add photos', 'Add note'])
          assert.equal(photos.noToolbar, true)
          assert.equal(photos.photoActionsReady, true)
          assert.equal(new Set(photos.icons).size, 3)
        }
        await evaluate(`document.querySelector('[role=tab][aria-selected=true]').focus()`)
        await key('Home', 36)
        await wait(`document.activeElement?.dataset.subsection==='${subsections[0]}'`)
        await key('End', 35)
        await wait(`document.activeElement?.dataset.subsection==='${subsections.at(-1)}'`)
        assert.equal(await evaluate(`document.activeElement.getAttribute('aria-selected')==='true'`), true)
        const previous = '.audit-subsection-pager [aria-label="Previous subsection"]'
        const next = '.audit-subsection-pager [aria-label="Next subsection"]'
        const hash = await evaluate('location.hash')
        assert.equal(await evaluate(`document.querySelector(${JSON.stringify(next)}).disabled`), true)
        await click(previous)
        await wait(`document.querySelector('[role=tab][aria-selected=true]').dataset.subsection==='${subsections.at(-2)}'`)
        await evaluate(`document.querySelector(${JSON.stringify(next)}).focus()`)
        await key('Enter', 13)
        await wait(`document.querySelector('[role=tab][aria-selected=true]').dataset.subsection==='${subsections.at(-1)}'`)
        await wait(`document.activeElement?.dataset.subsection==='${subsections.at(-1)}'`)
        await key('Home', 36)
        await wait(`document.querySelector('[role=tab][aria-selected=true]').dataset.subsection==='${subsections[0]}'`)
        assert.equal(await evaluate(`document.querySelector(${JSON.stringify(previous)}).disabled`), true)
        await click(next)
        await wait(`document.querySelector('[role=tab][aria-selected=true]').dataset.subsection==='${subsections[1]}'`)
        assert.equal(await evaluate('location.hash'), hash)
        await checkScreen(`${section}/keyboard`)
      }
    }
    await viewport(1180, 820); await tab(subsections[0])
    await screenshot(`${section}.png`)
  }
  const editors = [
    ['envelope', 'attics', 'add insulation area', 'envelope.ceilings'],
    ['envelope', 'attics', 'add attic entrance', 'envelope.entrances'],
    ['envelope', 'walls', 'add wall system', 'envelope.walls'],
    ['envelope', 'openings', 'add window type', 'envelope.windows'],
    ['envelope', 'openings', 'add skylight type', 'envelope.skylights'],
    ['envelope', 'openings', 'add exterior door', 'envelope.doors'],
    ['envelope', 'floors', 'add floor assembly', 'envelope.floors'],
    ['envelope', 'foundations', 'add basement', 'envelope.foundations'],
    ['hvac-dhw', 'zones', 'add distribution', 'distributionSystems'],
    ['hvac-dhw', 'zones', 'heating equipment', 'hvacSystems'],
    ['hvac-dhw', 'water', 'add water heater', 'waterHeaters'],
  ]
  // Distribution is added from the equipment it serves inside a zone.
  await evaluate(`(async()=>{
    const {IndexedDbAuditRepository}=await import('/src/repositories/IndexedDbAuditRepository.ts');
    const {createZone}=await import('/src/domain/hvac/zones.ts');
    const {answered}=await import('/src/domain/audit/fields.ts');
    const r=new IndexedDbAuditRepository();
    try{const job=await r.get('${jobId}');const zone=createZone(job);const id=zone?.id??job.hvacZones[0].id;
      job.hvacSystems[0].hvacZoneId=answered(id);await r.save(job)}finally{r.close()}
  })()`)
  await send('Page.reload'); await wait(`document.querySelector('.audit-shell')!==null`)
  for (const [section, subsection, action, collection] of editors) {
    await viewport(1180, 820); await navigate(section); await tab(subsection)
    if (collection !== 'distributionSystems' && collection !== 'waterHeaters') { await checkInlineEditor(action, subsection, collection); continue }
    // Distribution is added inside the open card of the equipment it serves.
    if (collection === 'distributionSystems') {
      await evaluate(`document.querySelector('button[data-review-record^="/hvacSystems"]').click()`)
      await wait(`document.querySelector('${card}')!==null`)
    }
    const before = await readJob()
    await openEditor(action)
    for (const [width, height] of tablets) {
      await viewport(width, height)
      await checkScreen(action, true)
    }
    await evaluate(`document.querySelector('dialog[open] input:not([type=checkbox]),dialog[open] select')?.focus()`)
    await viewport(820, 360); await checkScreen(`${action}/keyboard`, true)
    assert.equal(await evaluate(`document.activeElement.closest('dialog')!==null`), true)
    await key('Tab', 9)
    assert.equal(await evaluate(`document.activeElement.closest('dialog')!==null`), true)
    await key('Escape', 27)
    await wait(`document.querySelector('dialog[open]')===null`)
    assert.equal(await evaluate(`document.activeElement.matches('[data-rollout-open]')`), true)
    assert.equal(recordCount(await readJob(), collection), recordCount(before, collection), 'Cancel changed saved records')
    await viewport(1180, 820); await openEditor(action)
    await evaluate(`(() => {const b=[...document.querySelectorAll('dialog .audit-attic-modal-footer button')].find(e=>/^Save/.test(e.textContent.trim()));if(!b)throw new Error('Save action missing');b.dataset.rolloutSave='true'})()`)
    await click('[data-rollout-save]')
    await wait(`document.querySelector('dialog[open]')===null`)
    assert.equal(recordCount(await readJob(), collection), recordCount(before, collection) + 1, `Save did not persist ${collection}`)
    await send('Page.reload')
    await wait(`document.querySelector('[data-subsection="${subsection}"][aria-selected=true]')!==null`)
    assert.equal(recordCount(await readJob(), collection), recordCount(before, collection) + 1, `Reload lost ${collection}`)
  }
  for (const section of ['layout', 'review', 'recent', 'new']) {
    await navigate(section)
    for (const [width, height] of [...tablets, [768, 360], [390, 360]]) {
      await viewport(width, height); await checkScreen(section)
    }
    if (section === 'recent' || section === 'new') {
      assert.equal(await evaluate(`document.querySelector('.audit-workflow,.audit-layout-dock,.audit-job-context')===null`), true)
      await viewport(1180, 820); await screenshot(`${section}.png`)
    }
  }
  await viewport(1180, 820); await navigate('envelope'); await tab('attics')
  await reveal('.audit-record-toggle'); await click('.audit-record-toggle')
  await wait(`document.querySelector('${card}')!==null`)
  await screenshot('insulation-card.png'); await press('Done')
  await navigate('hvac-dhw'); await tab('zones')
  await evaluate(`document.querySelector('button[data-review-record^="/hvacSystems"]').click()`); await wait(`document.querySelector('${card}')!==null`)
  await screenshot('equipment-card.png')
  await navigate('job'); await tab('customer'); await viewport(768, 1024)
  await screenshot('portrait.png')
  await navigate('building'); await tab('general'); await viewport(1180, 820)
  assert.deepEqual(failures, [])
  console.log(JSON.stringify({ passed: true, viewportChecks: checks.length, editorsSavedAndReloaded: editors.length, geometry, checks }, null, 2))
} finally {
  await close()
}
