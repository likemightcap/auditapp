import assert from 'node:assert/strict'
import { connectDesignBrowser } from './helpers/designBrowser.mjs'

const { send, evaluate, wait, click, viewport, screenshot, close, failures } = await connectDesignBrowser()
const jobId = 'cleanup-pass-2-browser'
const dialog = 'dialog[open]'
const repo = body => evaluate(`(async()=>{
  const m=await import('/src/domain/audit/model.ts');
  const {answered}=await import('/src/domain/audit/fields.ts');
  const {IndexedDbAuditRepository}=await import('/src/repositories/IndexedDbAuditRepository.ts');
  const repo=new IndexedDbAuditRepository();
  try{const job=await repo.get('${jobId}');${body}}finally{repo.close()}
})()`)
const count = selector => evaluate(`document.querySelectorAll(${JSON.stringify(selector)}).length`)
const hide = () => wait(`!document.querySelector(${JSON.stringify(dialog)})`)
const shown = () => wait(`document.querySelector(${JSON.stringify(dialog)})!==null`)
const reveal = selector => evaluate(`document.querySelector(${JSON.stringify(selector)}).scrollIntoView({block:'center',behavior:'instant'})`)
const press = async selector => { await reveal(selector); await click(selector) }
const route = async (module, selector) => {
  const link = `.audit-workflow-item a[href="#/jobs/${jobId}/${module}"]`
  if (await count(link)) await press(link)
  else await evaluate(`location.hash='#/jobs/${jobId}/${module}'`)
  await wait(`location.hash==='#/jobs/${jobId}/${module}' && document.querySelector(${JSON.stringify(selector)})!==null`)
}
async function button(text, root = '.audit-info-body') {
  await evaluate(`(()=>{
    document.querySelector('[data-cleanup-click]')?.removeAttribute('data-cleanup-click');
    const button=[...document.querySelector(${JSON.stringify(root)}).querySelectorAll('button')]
      .find(item=>item.textContent.trim()===${JSON.stringify(text)});
    if(!button)throw new Error('Missing action: '+${JSON.stringify(text)});
    button.dataset.cleanupClick='true';
  })()`)
  await press('[data-cleanup-click]')
}
function fill(selector, value) {
  return evaluate(`(()=>{
    const el=document.querySelector(${JSON.stringify(selector)});
    if(!el)throw new Error('Missing field: '+${JSON.stringify(selector)});
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el),'value').set.call(el,${JSON.stringify(value)});
    el.dispatchEvent(new Event(el.tagName==='SELECT'?'change':'input',{bubbles:true}));
  })()`)
}
async function tab(id) {
  await press(`[role=tab][data-subsection="${id}"]`)
  await wait(`document.querySelector('[data-subsection="${id}"][aria-selected=true]')!==null`)
}
async function save(label = 'Save equipment') { await button(label, dialog); await hide() }
const closeModal = async () => { await press(`${dialog} [aria-label="Close without saving"]`); await hide() }
async function reload() {
  const previous = await evaluate('performance.timeOrigin')
  await send('Page.reload', { ignoreCache: true })
  await wait(`performance.timeOrigin !== ${previous} && document.querySelector('.audit-shell')!==null`)
}

try {
  await send('Runtime.enable')
  await wait(`document.querySelector('.audit-shell')!==null`)
  await repo(`if(job) await repo.delete(job.id,job.revision)`)
  await evaluate(`import('/tests/helpers/designSystem.fixture.ts').then(m=>m.seedDesignPrototype('${jobId}'))`)
  await repo(`
    const first=job.hvacSystems[0];
    first.heating.identity.manufacturer=answered('Sample Furnace Co.');
    first.cooling.identity.manufacturer=answered('Sample Cooling Co.');
    first.identity.model=answered('Legacy System Model');
    first.marker={layoutId:'old-layout',floorId:'old-floor',objectId:'old-heater',type:'heater'};
    const pump=m.hvacSchema.create(); pump.type=answered('central_heat_pump'); pump.category=answered('heating_cooling');
    job.hvacSystems.push(pump);
    const heat=m.hvacSchema.create(); heat.type=answered('resistance'); heat.category=answered('heating_only');
    job.hvacSystems.push(heat);
    const water=m.waterHeaterSchema.create(); water.marker={layoutId:'old-layout',floorId:'old-floor',objectId:'old-dhw',type:'dhw'};
    job.waterHeaters.push(water);
    job.billAccess.gasUtility=answered('private');
    const screening=m.screeningSchema.create(); screening.leak='detected'; screening.status='performed';
    job.testing.screening.push(screening);
    await repo.save(job);
    const layout=await repo.getLayout('${jobId}');
    layout.project.floors[0].entities.push(
      {id:'cleanup-knee-flat',type:'rectangle',x:0,y:0,width:5,height:8,rotation:0,label:'Knee Wall Flat',metadata:{}},
      {id:'cleanup-knee-vertical',type:'rectangle',x:5,y:0,width:1,height:8,rotation:0,label:'Knee Wall Vertical',metadata:{}});
    await repo.saveLayout(job.id,layout,layout.project);
  `)
  await viewport(1180, 820)
  await route('building', '.audit-building-information')
  await tab('general')
  const year = '[data-field-id="/building/yearBuilt"]'
  await press(`${year} .audit-year-value`)
  assert.deepEqual(await evaluate(`[...document.querySelectorAll('${year} .audit-year-grid button')].map(b=>b.textContent)`), ['2000s', '1900s', '1800s'])
  await screenshot('01-year-built.png')
  await press(`${year} [data-year="1900"]`)
  await press(`${year} [data-year="1950"]`)
  await press(`${year} [data-year="1957"]`)
  await wait(`document.querySelector('${year} .audit-year-value')?.textContent.trim()==='1957'`)
  await press(`${year} .audit-year-value`)
  await press(`${year} .audit-year-mode`)
  await press(`${year} input`)
  await evaluate(`document.querySelector('${year} input').select()`)
  await send('Input.insertText', { text: '1760' })
  await evaluate(`document.querySelector('${year} input').blur()`)
  await wait(`(async()=>{
    const {IndexedDbAuditRepository}=await import('/src/repositories/IndexedDbAuditRepository.ts');
    const repo=new IndexedDbAuditRepository();
    try{return (await repo.get('${jobId}')).building.yearBuilt.value===1760}finally{repo.close()}
  })()`)
  await route('envelope', '.audit-envelope-information')
  assert.equal(await repo('return job.building.yearBuilt.value'), 1760)
  await tab('attics')
  await press('.audit-attic-category:nth-child(3) .audit-attic-add')
  await shown()
  assert.equal(await count(`${dialog} input[list="audit-attic-location-presets"]`), 0)
  await press('[data-field-id="knee-subtype"] [data-value="value:flat"]')
  await press('.audit-attic-mapped-grid input')
  assert.equal(await evaluate(`document.querySelector('[data-field-id="area-coverage"] input').value`), '40')
  await screenshot('02-knee-wall.png')
  await save('Save insulation area')
  assert.match(await evaluate(`document.querySelector('.audit-attic-category:nth-child(3) .audit-attic-assembly-row').textContent`), /Knee Wall Flat 1/)
  await route('hvac-dhw', '.audit-mechanical')
  await tab('heating')
  await press('.audit-mechanical-list button:nth-child(1)'); await shown()
  const groups = () => evaluate(`[...document.querySelectorAll('[data-equipment-group]')].map(item=>item.dataset.equipmentGroup)`)
  assert.deepEqual(await groups(), ['general', 'heating', 'cooling'])
  assert.equal(await count(`${dialog} input[value="Sample Furnace Co."], ${dialog} input[value="Sample Cooling Co."]`), 2)
  assert.equal(await evaluate(`document.querySelector('dialog').textContent.includes('From Home Layout')`), false)
  for (const [w, h] of [[1180, 820], [1024, 768], [820, 1180], [768, 1024]]) {
    await viewport(w, h)
    assert.equal(await evaluate(`(()=>{
      const modal=document.querySelector('dialog'), box=modal.getBoundingClientRect(),
        body=modal.querySelector('.audit-attic-modal-body'), footer=modal.querySelector('.audit-attic-modal-footer'),
        before=footer.getBoundingClientRect().top;
      body.scrollTop=body.scrollHeight;
      const valid=box.top>=0&&box.bottom<=innerHeight&&box.left>=0&&box.right<=innerWidth&&
        body.scrollTop>0&&body.scrollWidth<=body.clientWidth&&before===footer.getBoundingClientRect().top&&scrollY===0;
      body.scrollTop=0; return valid;
    })()`), true, `${w}x${h}: bounded modal with internal scrolling and stationary footer`)
  }
  await screenshot('03-combined-general.png')
  await reveal('[data-equipment-group="heating"]')
  await screenshot('04-combined-heating.png')
  await reveal('[data-equipment-group="cooling"]')
  await screenshot('05-combined-cooling.png')
  await save()
  assert.equal(await repo('return job.hvacSystems[0].marker.objectId'), 'old-heater')
  await tab('cooling')
  assert.equal(await count('.audit-mechanical-list button'), 2)
  await press('.audit-mechanical-list button:nth-child(2)'); await shown()
  assert.deepEqual(await groups(), ['general', 'heating', 'cooling'])
  assert.equal(await evaluate(`[...document.querySelectorAll('dialog label')].filter(item=>item.textContent.trim()==='Manufacturer').length`), 1)
  await closeModal()
  await button('Add equipment'); await shown()
  assert.deepEqual(await groups(), ['general', 'cooling'])
  await closeModal()
  await tab('heating')
  await press('.audit-mechanical-list button:nth-child(3)'); await shown()
  assert.deepEqual(await groups(), ['general', 'heating'])
  assert.equal(await evaluate(`document.querySelector('dialog').textContent.includes('Condensing equipment')`), false)
  await reveal('[data-equipment-group="heating"]')
  await screenshot('06-heating-only.png')
  await closeModal()

  await tab('distribution')
  await button('Add distribution system'); await shown()
  const checks = `${dialog} fieldset:has(legend) input[type=checkbox]`
  await press(`${dialog} fieldset label:nth-of-type(1) input[type=checkbox]`)
  await press(`${dialog} fieldset label:nth-of-type(2) input[type=checkbox]`)
  assert.equal(await count(`${checks}:checked`), 2)
  await screenshot('07-distribution.png')
  await save()
  const ductId = await repo('return job.distributionSystems[0].id')
  await reload()
  const ductRow = `[data-review-record="/distributionSystems/${ductId}"]`
  await wait(`document.querySelector(${JSON.stringify(ductRow)})!==null`)
  await press(ductRow); await shown()
  assert.equal(await count(`${checks}:checked`), 2)
  await press(`${dialog} fieldset label:nth-of-type(2) input[type=checkbox]`)
  await save()
  assert.deepEqual(await repo('return job.hvacSystems.map(system=>system.distributionIds.length)'), [1, 0, 0])
  await tab('water')
  await press('.audit-mechanical-list button'); await shown()
  assert.equal(await evaluate(`document.querySelector('dialog').textContent.includes('From Home Layout')`), false)
  await save()
  assert.equal(await repo('return job.waterHeaters[0].marker.objectId'), 'old-dhw')

  await route('job', '.audit-job-information[aria-label="Job information editor"]')
  await tab('bills')
  for (const [key, file] of [['gasUtility', '08-gas-options.png'], ['electricUtility', '09-electric-options.png']]) {
    const selector = `[data-field-id="/billAccess/${key}"] select`
    await reveal(selector)
    // Native select popups are not in Chrome's screenshot surface. Expand the
    // actual rendered select to a listbox for the catalog screenshot only.
    await evaluate(`document.querySelector('${selector}').size=document.querySelector('${selector}').options.length`)
    await reveal(selector)
    await screenshot(file)
    await evaluate(`document.querySelector('${selector}').removeAttribute('size')`)
  }
  assert.match(await evaluate(`document.querySelector('[data-field-id="/billAccess/gasUtility"] option:checked').textContent`), /retained legacy selection/)
  await fill('[data-field-id="/billAccess/gasUtility"] select', 'value:other')
  await fill('[data-field-id="/billAccess/gasUtilityOther"] input', 'Custom Fuel Supplier')
  await fill('[data-field-id="/billAccess/electricUtility"] select', 'value:ace')
  await route('testing', '.audit-diagnostics-grid')
  await tab('safety')
  await button('Roof Leak')
  await fill('.audit-concern-details textarea', 'Synthetic stain at the rear roof junction.')
  await route('review', '.audit-review')
  await wait(`document.querySelector('.audit-review-findings')?.textContent.includes('Synthetic stain')`)
  await route('testing', '.audit-diagnostics-grid')
  await button('Roof Leak')
  await route('review', '.audit-review')
  await wait(`document.querySelector('.audit-review-findings')?.textContent.includes('Diagnostic fuel-leak screening')`)
  assert.equal(await evaluate(`document.querySelector('.audit-review-findings').textContent.includes('Synthetic stain')`), false)
  await reveal('.audit-review-findings')
  await screenshot('10-review-deselected.png')
  await reload()
  await wait(`document.querySelector('.audit-review-findings')?.textContent.includes('Diagnostic fuel-leak screening')`)
  assert.equal(await evaluate(`document.querySelector('.audit-review-findings').textContent.includes('Synthetic stain')`), false)
  assert.deepEqual(await repo(`return {gas:job.billAccess.gasUtilityOther.value,electric:job.billAccess.electricUtility.value}`),
    { gas: 'Custom Fuel Supplier', electric: 'ace' })
  await route('testing', '.audit-diagnostics-grid')
  await button('Roof Leak')
  await wait(`document.querySelector('.audit-concern-details textarea')?.value.includes('Synthetic stain')`)
  await route('review', '.audit-review')
  await wait(`document.querySelector('.audit-review-findings')?.textContent.includes('Synthetic stain')`)
  assert.deepEqual(failures, [])
  console.log('PASS: Cleanup Pass 2 native controls, persisted data, safety reactivation, and four tablet viewports.')
} finally { await close() }
