import assert from 'node:assert/strict'
import { connectDesignBrowser, delay } from './helpers/designBrowser.mjs'

const { send, evaluate, wait, click, viewport, screenshot, close, failures } = await connectDesignBrowser()
const job = 'phase9b-overview-demo'
const empty = 'phase9b-overview-empty'
const href = id => `#/jobs/${id}/layout`
const repo = body => evaluate(`(async()=>{
  const {IndexedDbAuditRepository}=await import('/src/repositories/IndexedDbAuditRepository.ts');
  const r=new IndexedDbAuditRepository();try{${body}}finally{r.close()}
})()`)
const read = () => repo(`return await r.getLayout('${job}')`)
const titles = () => evaluate(`[...document.querySelectorAll('.audit-floor-name')].map(e=>e.textContent)`)
const go = hash => evaluate(`location.hash=${JSON.stringify(hash)}`)
try {
  await send('Runtime.enable')
  await viewport(1180, 820)
  await wait(`Boolean(document.querySelector('.audit-shell'))`)
  await repo(`for(const id of ['${job}','${empty}']){const old=await r.get(id);if(old)await r.delete(id,old.revision)}
    const {createAuditJob}=await import('/src/domain/audit/model.ts');const record=createAuditJob();record.id='${empty}';await r.create(record);`)
  await evaluate(`import('/tests/helpers/designSystem.fixture.ts').then(m=>m.seedDesignPrototype('${job}'))`)
  await repo(`const old=await r.getLayout('${job}');const p=old.project;const first=p.floors[0];
    first.name='Main Floor';
    first.entities.push({id:'saved-label',type:'text',x:12,y:18,width:5,height:2,rotation:0,label:'Living area',metadata:{}});
    first.entities.push({id:'utility',type:'heater',x:16,y:10,width:3,height:3,rotation:0,label:'Furnace',metadata:{}});
    for(const [i,name] of ['Lower Level','Guest Suite','Loft Studio','Attic Storage'].entries()){
      p.floors.push({...structuredClone(first),id:'level-'+i,name,entities:[{...structuredClone(first.entities[0]),
        id:'shape-'+i,label:name,width:28+i*4,height:23+i*3}]});
    }
    await r.saveLayout('${job}',old,p);`)
  const before = await read()
  await go(`#/jobs/${job}/building`)
  await wait(`Boolean(document.querySelector('.audit-workflow-step[href$="/layout"]'))`)
  await click('.audit-workflow-step[href$="/layout"]')
  await wait(`location.hash===${JSON.stringify(href(job))} && Boolean(document.querySelector('.audit-floor-grid'))`)
  await wait(`document.querySelectorAll('.audit-floor-image[src^="blob:"]').length>=2 ||
    document.body.textContent.includes('Preview unavailable')`)
  assert.equal(await evaluate(`document.querySelectorAll('.audit-floor-image[src^="blob:"]').length >= 2`), true, 'Preview renderer failed')
  assert.deepEqual(await titles(), ['Main Floor', 'Lower Level', 'Guest Suite', 'Loft Studio', 'Attic Storage'])
  await wait(`document.querySelectorAll('.audit-floor-image[src^="blob:"]').length>=2 &&
    [...document.querySelectorAll('.audit-floor-image[src^="blob:"]')].every(img=>img.complete&&img.naturalWidth>0)`)
  const initialUrl = await evaluate(`document.querySelector('.audit-floor-image').src`)
  const svg = await evaluate(`(async()=>{
    const text=await (await fetch(document.querySelector('.audit-floor-image').src)).text();
    const svg=new DOMParser().parseFromString(text,'image/svg+xml');
    return {white:!!svg.querySelector('rect[fill="#ffffff"]'),grid:!!svg.querySelector('line[data-export-grid]'),
      label:text.toLowerCase().includes('living area'),utility:!!svg.querySelector('.map-entity-heater image'), dimensions:!!svg.querySelector('.rect-guides')};
  })()`)
  assert.deepEqual(svg, { white: true, grid: false, label: true, utility: true, dimensions: true })
  for (const [w, h] of [[1180,820], [1024,768], [768,1024], [820,1180]]) {
    await viewport(w, h)
    for (const collapsed of [false, true]) {
      if (await evaluate(`document.querySelector('.audit-shell').dataset.sidebarCollapsed!=='${collapsed}'`)) {
        await wait(`(()=>{const e=document.querySelector('.audit-sidebar-toggle'),r=e.getBoundingClientRect();
          return e.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))})()`)
        await click('.audit-sidebar-toggle')
        await delay(200)
      }
      assert.equal(await evaluate(`(()=>{
        const p=document.querySelector('.audit-layout-previews'), f=document.querySelector('.audit-workflow-footer');
        const actions=[...document.querySelectorAll('.audit-layout-actions button')];
        const pos=actions.map(a=>a.getBoundingClientRect());
        return document.documentElement.scrollHeight<=innerHeight && document.documentElement.scrollWidth<=innerWidth &&
          p.scrollHeight>p.clientHeight && pos.every(r=>r.height>=44 && r.top>=p.getBoundingClientRect().bottom-1 && r.bottom<=f.getBoundingClientRect().top) &&
          getComputedStyle(document.querySelector('.audit-floor-grid')).gridTemplateColumns.split(' ').length===2;
      })()`), true, `${w}x${h}, rail collapsed=${collapsed}`)
      assert.equal(await evaluate(`document.querySelector('.audit-floor-image').src`), initialUrl)
    }
    if (w === 1180) await screenshot('layout-overview-landscape.png')
    if (w === 820) await screenshot('layout-overview-portrait.png')
  }
  await click('.audit-floor-open')
  await wait(`document.querySelector('.audit-floor-dialog[open] img')?.complete`)
  assert.equal(await evaluate(`document.querySelector('.audit-floor-dialog img').src`), initialUrl)
  await screenshot('layout-overview-enlarged.png')
  await click('.audit-floor-dialog footer button')
  await wait(`!document.querySelector('.audit-floor-dialog[open]')`)
  assert.equal(await evaluate(`document.activeElement===document.querySelector('.audit-floor-open')`), true)
  assert.deepEqual(await read(), before, 'Preview navigation and enlargement must not mutate the saved map')
  await click('.audit-workflow-footer a[aria-label^="Previous"]')
  await wait(`location.hash.endsWith('/testing') && Boolean(document.querySelector('.audit-workflow-footer a[href$="/layout"]'))`)
  assert.equal(await evaluate(`fetch(${JSON.stringify(initialUrl)}).then(()=>false,()=>true)`), true, 'Leaving the overview revokes tile URLs')
  await click('.audit-workflow-footer a[href$="/layout"]')
  await wait(`Boolean(document.querySelector('.audit-floor-image[src^="blob:"]'))`)
  await click('.audit-workflow-footer a[href$="/review"]')
  await wait(`location.hash.endsWith('/review') && Boolean(document.querySelector('.audit-workflow-footer a[href$="/layout"]'))`)
  await click('.audit-workflow-footer a[href$="/layout"]')
  await wait(`Boolean(document.querySelector('.audit-layout-actions button:first-child'))`)
  await click('.audit-layout-actions button:first-child')
  await wait(`location.pathname.endsWith('/index.html') && Boolean(document.querySelector('svg.workspace'))`)
  await click('[aria-label="Export PDF"]')
  await wait(`document.querySelector('.export-pdf-preview-image')?.naturalWidth>0`)
  assert.equal(await evaluate(`document.querySelector('.export-pdf-preview-image').src.startsWith('data:image/png')`), true)
  await click('.export-pdf-modal .cancel')
  await repo(`const old=await r.getLayout('${job}');const p=old.project;
    p.floors[0].name='Updated Main';p.floors[0].entities.find(e=>e.id==='saved-label').label='Updated drawing';p.floors.pop();
    p.floors.push({...structuredClone(p.floors[1]),id:'new',name:'New Roof Deck'});await r.saveLayout('${job}',old,p);`)
  await click('.return-btn')
  await wait(`location.hash===${JSON.stringify(href(job))} && document.querySelector('.audit-floor-name')?.textContent==='Updated Main'`)
  assert.deepEqual(await titles(), ['Updated Main', 'Lower Level', 'Guest Suite', 'Loft Studio', 'New Roof Deck'])
  await wait(`Boolean(document.querySelector('.audit-floor-image[src^="blob:"]'))`)
  assert.equal(await evaluate(`fetch(document.querySelector('.audit-floor-image').src).then(r=>r.text()).then(t=>t.toLowerCase().includes('updated drawing'))`), true)
  await go(href(empty))
  await wait(`document.querySelector('.audit-layout-empty')?.textContent.includes('No Home Layout Yet')`)
  assert.deepEqual(await titles(), [])
  assert.equal(await evaluate(`document.querySelectorAll('iframe.audit-floor-render-frame').length`), 0)
  await screenshot('layout-overview-empty.png')
  await repo(`const p=structuredClone((await r.getLayout('${job}')).project);p.floors=[];p.activeFloorId='';await r.saveLayout('${empty}',null,p);`)
  await send('Page.reload', { ignoreCache: true })
  await wait(`document.querySelector('.audit-layout-empty')?.textContent.includes('No Saved Levels')`)
  await evaluate(`(async()=>{
    const {AUDIT_DATABASE_NAME,AUDIT_LAYOUT_STORE}=await import('/src/repositories/auditMigrations.ts');
    const db=await new Promise((resolve,reject)=>{
      const request=indexedDB.open(AUDIT_DATABASE_NAME);
      request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error);
    });
    try{await new Promise((resolve,reject)=>{
      const tx=db.transaction(AUDIT_LAYOUT_STORE,'readwrite'), store=tx.objectStore(AUDIT_LAYOUT_STORE);
      const request=store.index('jobId').get('${empty}');
      request.onsuccess=()=>store.put({...request.result,project:{...request.result.project,activeFloorId:'missing'}});
      tx.oncomplete=()=>resolve();tx.onabort=()=>reject(tx.error);
    })}finally{db.close()}
  })()`)
  await send('Page.reload', { ignoreCache: true })
  await wait(`document.querySelector('.audit-layout-empty')?.textContent.includes('Home Layout could not be loaded')`)
  assert.deepEqual(await titles(), [])
  assert.deepEqual(failures, [])
  console.log('PASS: saved floor previews, export style, navigation, revision refresh, isolation, enlargement and eight tablet layouts.')
} finally { await close() }
