import assert from 'node:assert/strict'
import { connectDesignBrowser } from './helpers/designBrowser.mjs'

const { send, evaluate, wait, click, viewport, screenshot, close, failures } = await connectDesignBrowser()
const jobId = 'phase9-diagnostics-example'
const route = `#/jobs/${jobId}/testing`
const repo = body => evaluate(`(async()=>{
  const {IndexedDbAuditRepository}=await import('/src/repositories/IndexedDbAuditRepository.ts');
  const repo=new IndexedDbAuditRepository();
  try{const job=await repo.get(${JSON.stringify(jobId)});${body}}finally{repo.close()}
})()`)
async function button(text, root = '.audit-info-body') {
  await evaluate(`(()=>{
    document.querySelector('[data-diagnostic-click]')?.removeAttribute('data-diagnostic-click');
    const el=[...document.querySelector(${JSON.stringify(root)}).querySelectorAll('button')].find(e=>e.textContent.trim()===${JSON.stringify(text)});
    if(!el)throw new Error('Missing action: '+${JSON.stringify(text)});
    el.dataset.diagnosticClick='true'; el.scrollIntoView({block:'center',behavior:'instant'});
  })()`)
  await click('[data-diagnostic-click]')
}
async function field(label, value, root = 'dialog[open]') {
  await evaluate(`(()=>{
    const el=[...document.querySelector(${JSON.stringify(root)}).querySelectorAll('input,select,textarea')]
      .find(e=>e.labels?.[0]&&[...e.labels[0].childNodes].filter(node=>node.nodeType===3)
        .map(node=>node.textContent).join('').trim()===${JSON.stringify(label)});
    if(!el)throw new Error('Missing field: '+${JSON.stringify(label)});
    el.scrollIntoView({block:'center',behavior:'instant'});
    const proto=Object.getPrototypeOf(el);
    Object.getOwnPropertyDescriptor(proto,'value').set.call(el,${JSON.stringify(value)});
    el.dispatchEvent(new Event(el.tagName==='SELECT'?'change':'input',{bubbles:true}));
  })()`)
}
async function tab(id) {
  await evaluate(`document.querySelector('[data-subsection="${id}"]').scrollIntoView({block:'nearest',behavior:'instant'})`)
  await click(`[data-subsection="${id}"]`)
  await wait(`document.querySelector('[data-subsection="${id}"][aria-selected="true"]')!==null`)
}
const opened = () => wait(`document.querySelector('dialog[open]')!==null`)
async function save() {
  await button('Save', 'dialog[open]')
  await wait(`document.querySelector('dialog[open]')===null`)
}
try {
  await send('Runtime.enable')
  await wait(`document.querySelector('.audit-shell')!==null`)
  await repo(`if(job)await repo.delete(job.id,job.revision)`)
  await evaluate(`import('/src/audit-shell/workspacePreference.ts').then(m=>localStorage.removeItem(m.workspacePreferenceKey('${jobId}')))`)
  await evaluate(`import('/tests/helpers/designSystem.fixture.ts').then(m=>m.seedDesignPrototype('${jobId}'))`)
  await repo(`const {distributionSchema}=await import('/src/domain/audit/model.ts');
    const {answered}=await import('/src/domain/audit/fields.ts');
    const d=distributionSchema.create(); d.id='phase9-duct'; d.name=answered('Main supply and return'); d.type=answered('ducted');
    job.distributionSystems.push(d); await repo.save(job);`)
  await viewport(1180, 820)
  await evaluate(`location.hash=${JSON.stringify(route)}`)
  await wait(`document.querySelector('.audit-diagnostics-grid')!==null`)
  await button('Mold / Mildew')
  await button('Roof Leak')
  await field('Mold / Mildew comment', 'Mold-like growth at window trim; not confirmed.', '.audit-info-body')
  await field('Roof Leak comment', 'Staining below rear roof junction.', '.audit-info-body')
  await button('Roof Leak')
  assert.equal(await evaluate(`document.querySelectorAll('.audit-concern-details textarea').length`), 1)
  await button('Roof Leak')
  await wait(`document.querySelectorAll('.audit-concern-details textarea')[1]?.value==='Staining below rear roof junction.'`)
  await evaluate(`document.querySelector('.audit-info-body').scrollTop=0`)
  await screenshot('01-health-safety.png')
  await viewport(820, 1180)
  assert.equal(await evaluate(`(()=>{
    const panel=document.querySelector('.audit-info-body'), before=panel.scrollTop;
    panel.scrollTop=panel.scrollHeight;
    const scrolled=panel.scrollTop>before&&scrollY===0&&getComputedStyle(panel).overflowY==='auto';
    panel.scrollTop=0;
    return scrolled;
  })()`), true, 'Health & Safety must scroll inside its panel at tablet portrait width')
  await screenshot('07-tablet-portrait.png')
  await viewport(1180, 820)
  await tab('blower')
  await button('Add Test'); await opened()
  await field('Test status', 'performed')
  await field('Actual building pressure (Pa)', '-50')
  await field('Airflow at actual pressure (CFM)', '1450')
  await button('Use Home Layout values', 'dialog[open]')
  await save()
  await wait(`document.querySelector('.audit-diagnostic-record').textContent.includes('ACH50 (calculated)')`)
  await button('Add Test'); await opened()
  await field('Test status', 'deferred')
  await field('Reason testing was stopped or not completed', 'Occupant access restrictions; not performed.')
  await save()
  await screenshot('02-blower-door.png')
  await tab('caz')
  await button('Add Zone'); await opened()
  await field('Zone name / location', 'Basement mechanical room')
  await click('dialog input[type="checkbox"]')
  await save()
  await screenshot('03-caz-overview.png')
  const zone = await repo('return {zone:job.testing.caz[0].id, equipment:job.hvacSystems[0].id}')
  await button('Add Combustion Test'); await opened()
  await field('Combustion appliance zone', zone.zone)
  await field('Existing equipment', zone.equipment)
  await field('Test status', 'performed')
  await field('Appliance / vent configuration', 'draft_hood')
  await field('Draft pressure (Pa)', '-3.25')
  await field('Flue CO as measured (ppm)', '24')
  await field('Air-free CO (instrument or documented result) (ppm)', '36')
  await evaluate(`document.querySelector('dialog .audit-attic-modal-body').scrollTop=0`)
  await screenshot('04-combustion-modal.png')
  await viewport(768, 360)
  assert.equal(await evaluate(`(()=>{const d=document.querySelector('dialog'), r=d.getBoundingClientRect();
    return r.top>=0&&r.bottom<=innerHeight&&d.querySelector('.audit-attic-modal-body').clientHeight>=60})()`), true)
  await viewport(1180, 820)
  await save()
  await tab('duct')
  await button('Add Duct Test'); await opened()
  await field('Distribution system', 'phase9-duct')
  await field('Test status', 'performed')
  await field('Actual test pressure (Pa)', '25')
  await field('Measured total leakage (CFM)', '112')
  await field('Measured leakage to outside (CFM)', '43')
  await save()
  await screenshot('05-duct-testing.png')
  await tab('ventilation')
  await button('Add Fan'); await opened()
  await field('Ventilation type', 'bathroom')
  await field('Location', 'Second-floor bathroom')
  await field('Rated airflow (CFM)', '80')
  await field('Measured airflow (CFM)', '64.5')
  await save()
  await screenshot('06-ventilation.png')
  await button('Add Fan'); await opened()
  await field('Location', 'This draft should not persist')
  await button('Cancel', 'dialog[open]')
  await send('Page.reload', { ignoreCache: true })
  await wait(`document.querySelector('[data-subsection="ventilation"][aria-selected="true"]')!==null &&
    document.querySelector('.audit-diagnostic-record')?.textContent.includes('Second-floor bathroom')`)
  const testing = await repo('return job.testing')
  assert.deepEqual(testing.safety.map(record => record.notes.value), [
    'Mold-like growth at window trim; not confirmed.', 'Staining below rear roof junction.',
  ])
  assert.equal(testing.blowerTests[0].volume.provenance.source, 'map_geometry')
  assert.equal(testing.blowerTests[1].status, 'deferred')
  assert.equal(testing.blowerTests[1].airflow.state, 'unanswered')
  assert.equal(testing.combustionTests[0].draft.value.value, -3.25)
  assert.equal(testing.combustionTests[0].measuredCo.value.value, 24)
  assert.equal(testing.combustionTests[0].airFreeCo.value.value, 36)
  assert.equal(testing.ductTests[0].total.value.value, 112)
  assert.equal(testing.ductTests[0].outside.value.value, 43)
  assert.equal(testing.ventilation.length, 1)
  assert.equal(testing.ventilation[0].rated.value.value, 80)
  assert.equal(testing.ventilation[0].airflow.value.value, 64.5)
  assert.deepEqual(failures, [])
  console.log('PASS: diagnostic records, safety comment recovery, map provenance, modal cancel, short viewport, and reload')
} finally {
  await close()
}
