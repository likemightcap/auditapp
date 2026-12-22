import assert from 'node:assert/strict'
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFRawStream, decodePDFRawStream } from 'pdf-lib'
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
const floorScenes = () => evaluate(`(async()=>{
  const scenes=[];
  for(const img of document.querySelectorAll('img.audit-floor-image')){
    const svg=new DOMParser().parseFromString(await (await fetch(img.src)).text(),'image/svg+xml').documentElement;
    svg.style.cssText='position:fixed;left:-2000px;top:0';
    document.body.append(svg);
    try{
      const group=svg.querySelector(':scope > g'), matrix=group.transform.baseVal.consolidate().matrix, box=group.getBBox();
      scenes.push({transform:group.getAttribute('transform'),viewBox:svg.getAttribute('viewBox'),
        bounds:[box.x*matrix.a+matrix.e,box.y*matrix.d+matrix.f,(box.x+box.width)*matrix.a+matrix.e,(box.y+box.height)*matrix.d+matrix.f],
        outline:!!group.querySelector('.rect-guides')});
    }finally{svg.remove()}
  }
  return scenes;
})()`)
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
    for(const [i,[name,floorPreset,x,y,width,height]] of [
      ['Lower Level','BASEMENT_CRAWLSPACE',0,0,46,41], ['Guest Suite / Addition','FIRST_FLOOR',-20,13,21,18],
      ['Loft Studio','SECOND_FLOOR',42,-14,17,23], ['Attic Storage (Empty)','ATTIC',0,0,0,0],
      ['Partial Upper Level','THIRD_FLOOR',30,48,6,4],
    ].entries()){
      const entities=!width?[]:[{...structuredClone(first.entities[0]),id:'shape-'+i,
        label:i===0?'':name,x,y,width,height}];
      if(i===4) entities[0].type='line';
      p.floors.push({...structuredClone(first),id:'level-'+i,name,floorPreset,entities});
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
  assert.deepEqual(await titles(), ['Main Floor', 'Lower Level', 'Guest Suite / Addition', 'Loft Studio', 'Attic Storage (Empty)', 'Partial Upper Level'])
  await wait(`document.querySelectorAll('.audit-floor-image[src^="blob:"]').length>=2 &&
    [...document.querySelectorAll('.audit-floor-image[src^="blob:"]')].every(img=>img.complete&&img.naturalWidth>0)`)
  await wait(`document.querySelector('img.audit-model-image')?.naturalWidth > 0`)
  assert.equal(await evaluate(`document.querySelector('.audit-layout-actions button:nth-child(2):enabled')?.textContent.trim()`), 'Open 3D Model')
  const initialUrl = await evaluate(`document.querySelector('.audit-floor-image').src`)
  const svg = await evaluate(`(async()=>{
    const text=await (await fetch(document.querySelector('.audit-floor-image').src)).text();
    const svg=new DOMParser().parseFromString(text,'image/svg+xml');
    return {theme:svg.documentElement.dataset.planTheme, white:!!svg.querySelector('rect[fill="#ffffff"]'),grid:!!svg.querySelector('line[data-export-grid]'),
      label:text.toLowerCase().includes('living area'),utility:!!svg.querySelector('.map-entity-heater image'), dimensions:!!svg.querySelector('.rect-guides')};
  })()`)
  assert.deepEqual(svg, { theme: 'light', white: true, grid: false, label: true, utility: true, dimensions: true })
  for (const [w, h] of [[1180,820], [1024,768], [768,1024], [820,1180]]) {
    await viewport(w, h)
    for (const collapsed of [false, true]) {
      if (await evaluate(`document.querySelector('.audit-shell').dataset.sidebarCollapsed!=='${collapsed}'`)) {
        await wait(`(()=>{const e=document.querySelector('.audit-sidebar-toggle'),r=e.getBoundingClientRect();
          return e.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))})()`)
        await click('.audit-sidebar-toggle')
        await delay(200)
      }
      const frame = await evaluate(`(()=>{
        const p=document.querySelector('.audit-layout-previews'), f=document.querySelector('.audit-workflow-footer');
        const overview=document.querySelector('.audit-property-overview'), context=document.querySelector('.audit-job-context');
        const actions=[...document.querySelectorAll('.audit-layout-actions button')];
        const pos=actions.map(a=>a.getBoundingClientRect());
        return { viewport:document.documentElement.scrollHeight<=innerHeight && document.documentElement.scrollWidth<=innerWidth,
          noToolbar:!document.querySelector('.audit-property-toolbar'),
          header:Math.abs(overview.getBoundingClientRect().top-context.getBoundingClientRect().top)<1,
          scroll:p.scrollHeight>p.clientHeight,
          actions:pos.every(r=>r.height>=44 && r.top>=p.getBoundingClientRect().bottom-1 && r.bottom<=f.getBoundingClientRect().top),
          columns:getComputedStyle(document.querySelector('.audit-floor-grid')).gridTemplateColumns.split(' ').length,
          ...(!pos.every(r=>r.height>=44 && r.top>=p.getBoundingClientRect().bottom-1 && r.bottom<=f.getBoundingClientRect().top) &&
            { positions:[p.getBoundingClientRect().bottom, f.getBoundingClientRect().top, ...pos.map(r=>[r.top,r.bottom,r.height])] }) };
      })()`)
      assert.deepEqual(frame, { viewport:true, noToolbar:true, header:true, scroll:true, actions:true, columns:2 }, `${w}x${h}, rail collapsed=${collapsed}`)
      assert.equal(await evaluate(`document.querySelector('.audit-floor-image').src`), initialUrl)
    }
    if (w === 1180) await screenshot('uniform-layout-landscape.png')
    if (w === 820) await screenshot('uniform-layout-portrait.png')
  }
  await evaluate(`document.querySelector('.audit-layout-previews').scrollTop=1e6`)
  await wait(`document.querySelectorAll('img.audit-floor-image').length===6`)
  const scenes = await floorScenes()
  assert.equal(new Set(scenes.map(scene => scene.transform)).size, 1)
  assert.deepEqual(scenes.map(scene => scene.viewBox), Array(6).fill('0 0 1000 750'))
  assert.equal(scenes[4].outline, false)
  assert.equal(scenes[2].outline && scenes[3].outline, true)
  assert.ok(scenes[2].bounds[0] < scenes[0].bounds[0] && scenes[3].bounds[1] < scenes[0].bounds[1])
  assert.ok(scenes[2].bounds[2] - scenes[2].bounds[0] < scenes[0].bounds[2] - scenes[0].bounds[0])
  for (const [left, top, right, bottom] of scenes.filter((_, i) => i !== 4).map(scene => scene.bounds)) {
    assert.ok(left >= 23 && top >= 23 && right <= 977 && bottom <= 727, `Unpadded geometry: ${[left, top, right, bottom]}`)
  }
  await evaluate(`(()=>{
    const grid=document.querySelector('.audit-layout-previews');
    const target=document.querySelectorAll('.audit-floor-open')[2];
    grid.scrollTop+=target.getBoundingClientRect().top-grid.getBoundingClientRect().top-30;
  })()`)
  await delay(150)
  await screenshot('uniform-layout-offset-floors.png')
  await evaluate(`document.querySelector('.audit-layout-previews').scrollTop=0`)
  await delay(150)
  await click('.audit-floor-open')
  await wait(`document.querySelector('.audit-floor-dialog[open] img')?.complete`)
  assert.equal(await evaluate(`document.querySelector('#audit-floor-title')?.textContent?.includes('Main Floor')`), true)
  assert.equal(await evaluate(`document.querySelector('.audit-floor-dialog-position')?.textContent?.trim()`), '1 of 6')
  assert.equal(await evaluate(`document.querySelector('.audit-floor-dialog [aria-label="Previous saved floor"]').disabled`), true)
  assert.equal(await evaluate(`document.querySelector('.audit-floor-dialog [aria-label="Next saved floor"]').disabled`), false)
  assert.equal(await evaluate(`document.querySelector('.audit-floor-dialog img').src.startsWith('blob:')`), true)
  assert.equal(await evaluate(`(async()=>{
    const source=document.querySelector('.audit-floor-dialog img').src;
    const text=await (await fetch(source)).text();
    const svg=new DOMParser().parseFromString(text,'image/svg+xml');
    return svg.querySelector(':scope > g')?.getAttribute('transform');
  })()`), scenes[0].transform)
  await click('.audit-floor-dialog [aria-label="Next saved floor"]')
  await wait(`document.querySelector('.audit-floor-dialog-position')?.textContent?.trim()==='2 of 6'`)
  assert.equal(await evaluate(`document.querySelector('#audit-floor-title')?.textContent?.includes('Lower Level')`), true)
  assert.equal(await evaluate(`document.querySelector('.audit-floor-dialog [aria-label="Previous saved floor"]').disabled`), false)
  assert.equal(await evaluate(`document.querySelector('.audit-floor-dialog img').src!==${JSON.stringify(initialUrl)}`), true)
  for (const target of ['3 of 6', '4 of 6', '5 of 6', '6 of 6']) {
    await click('.audit-floor-dialog [aria-label="Next saved floor"]')
    await wait(`document.querySelector('.audit-floor-dialog-position')?.textContent?.trim()===${JSON.stringify(target)}`)
  }
  await wait(`document.querySelector('.audit-floor-dialog-position')?.textContent?.trim()==='6 of 6'`)
  assert.equal(await evaluate(`document.querySelector('#audit-floor-title')?.textContent?.includes('Partial Upper Level')`), true)
  assert.equal(await evaluate(`document.querySelector('.audit-floor-dialog [aria-label="Next saved floor"]').disabled`), true)
  await click('.audit-floor-dialog [aria-label="Previous saved floor"]')
  await wait(`document.querySelector('.audit-floor-dialog-position')?.textContent?.trim()==='5 of 6'`)
  assert.equal(await evaluate(`document.querySelector('#audit-floor-title')?.textContent?.includes('Attic Storage (Empty)')`), true)
  await screenshot('uniform-layout-enlarged.png')
  await click('.audit-floor-dialog .audit-floor-dialog-close')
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
  await evaluate(`new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))))`)
  const camera = () => evaluate(`document.querySelector('svg.workspace > g').getAttribute('transform')`)
  const cameraBefore = await camera()
  await evaluate(`(()=>{
    window.floorExportRenders=[];
    window.addEventListener('message',event=>{
      if(event.data?.type==='layout-preview-result'&&event.data.image){
        window.floorExportRenders.push({frame:event.data.frame,image:event.data.image});
      }
    });
    const original=HTMLAnchorElement.prototype.click;
    HTMLAnchorElement.prototype.click=function(){
      if(!this.download.endsWith('.pdf')) return original.call(this);
      window.exportedPdf=fetch(this.href).then(r=>r.blob()).then(blob=>new Promise(resolve=>{
        const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.readAsDataURL(blob);
      }));
    };
  })()`)
  await click('.files-toggle')
  await click('[aria-label="Export PDF"]')
  await wait(`document.querySelector('.export-pdf-preview-image')?.naturalWidth>0`)
  assert.equal(await evaluate(`document.querySelector('.export-pdf-preview-image').src.startsWith('data:image/png')`), true)
  assert.equal(await evaluate(`document.querySelector('.export-pdf-preview-image').naturalWidth / document.querySelector('.export-pdf-preview-image').naturalHeight`), 4 / 3)
  assert.deepEqual(await evaluate(`(async()=>{
    const svg=new DOMParser().parseFromString(await window.floorExportRenders[0].image.text(),'image/svg+xml');
    return [svg.documentElement.dataset.planTheme,['#8cb7f1', '#a8c8ee', '#435875'].every(color => svg.querySelector('style').textContent.includes(color))];
  })()`), ['default', true])
  await screenshot('uniform-pdf-live-preview.png')
  await evaluate(`(()=>{
    const modal=document.querySelector('.export-pdf-modal');
    [...modal.querySelectorAll('button')].find(e=>e.textContent.trim()==='DARK THEME').click();
    [...modal.querySelectorAll('[role=radio]')].find(e=>/gray/i.test(e.getAttribute('aria-label'))).click();
    [...modal.querySelectorAll('input[type=checkbox]')].forEach((input,i)=>{
      if(input.checked!==(i!==2)) input.click();
    });
  })()`)
  await wait(`window.floorExportRenders.length===2 && document.querySelector('.export-pdf-preview-image')?.naturalWidth>0 &&
    !document.querySelector('.export-pdf-preview-loading')`)
  assert.deepEqual(await evaluate(`(async()=>{
    const svg=new DOMParser().parseFromString(await window.floorExportRenders[1].image.text(),'image/svg+xml');
    return {
      dark: Boolean(svg.querySelector('rect[fill="#1b3530"]')),
      grid: svg.querySelectorAll('line[data-export-grid]').length>30,
      guides: Boolean(svg.querySelector('.rect-guides, text.dim-label')),
      labels: Boolean(svg.querySelector('text')),
      utility: Boolean(svg.querySelector('.map-entity-heater'))
    };
  })()`), { dark: true, grid: true, guides: false, labels: false, utility: false })
  await click('.export-pdf-modal .okay')
  await wait(`Boolean(window.exportedPdf)`)
  const pdfUri = await evaluate(`window.exportedPdf`)
  const pdf = await PDFDocument.load(Buffer.from(pdfUri.split(',')[1], 'base64'))
  assert.ok(pdf.getPageCount() <= 2, 'All floors share one page, with at most a details sheet for this layout')
  const [page] = pdf.getPages()
  assert.deepEqual(page.getSize(), { width: 612, height: 792 })
  const layers = pdf.catalog.lookup(PDFName.of('OCProperties'), PDFDict)
  const refs = layers.lookup(PDFName.of('OCGs'), PDFArray).asArray()
  const config = layers.lookup(PDFName.of('D'), PDFDict)
  assert.equal(refs.length, 6)
  assert.deepEqual(config.lookup(PDFName.of('RBGroups'), PDFArray).lookup(0, PDFArray).asArray(), refs)
  assert.equal(config.lookup(PDFName.of('ON'), PDFArray).size(), 1)
  assert.equal(config.lookup(PDFName.of('OFF'), PDFArray).size(), 5)
  const tabs = page.node.Annots()
  assert.equal(tabs.size(), 6)
  refs.forEach((ref, i) => {
    const action = tabs.lookup(i, PDFDict).lookup(PDFName.of('A'), PDFDict)
    assert.equal(action.get(PDFName.of('S')).toString(), '/SetOCGState')
    assert.deepEqual(action.lookup(PDFName.of('State'), PDFArray).asArray(),
      [PDFName.of('OFF'), ...refs.filter(other => other !== ref), PDFName.of('ON'), ref])
  })
  const contents = page.node.Contents()
  assert.ok(contents instanceof PDFArray)
  const stream = pdf.context.lookup(contents.get(0), PDFRawStream)
  const instructions = Buffer.from(decodePDFRawStream(stream).decode()).toString()
  const groups = [...instructions.matchAll(/\/OC \/Floor(\d+) BDC([\s\S]*?)EMC/g)]
  assert.deepEqual(groups.map(g => g[1]).sort(), ['0', '1', '2', '3', '4', '5'])
  const placements = groups.map(group => group[2].match(/^564 0 0 423 [\d. -]+ cm$/m)?.[0])
  assert.ok(placements[0], 'Floor image has a fixed 4:3 draw box')
  assert.equal(new Set(placements).size, 1, 'Floor draw placement must be identical on all layers')
  const exportFrames = await evaluate(`window.floorExportRenders.map(render=>render.frame)`)
  assert.equal(exportFrames.length, 8)
  assert.equal(new Set(exportFrames.map(({ x, y, zoom }) => `translate(${x},${y}) scale(${zoom})`)).size, 1)
  assert.equal(`translate(${exportFrames[0].x},${exportFrames[0].y}) scale(${exportFrames[0].zoom})`, scenes[0].transform)
  assert.equal(await camera(), cameraBefore, 'PDF and Live Preview must not move the editor camera')
  assert.deepEqual(await read(), before, 'PDF and Live Preview must not save changes to the layout')
  await wait(`!document.querySelector('.export-pdf-modal') && !document.querySelector('.files-toggle').disabled`)
  await repo(`const old=await r.getLayout('${job}');const p=old.project;
    p.floors[0].name='Updated Main';p.floors[0].entities.find(e=>e.id==='saved-label').label='Updated drawing';p.floors.pop();
    const deck={...structuredClone(p.floors[1]),id:'new',name:'New Roof Deck'};
    deck.entities[0].x=135; p.floors.push(deck);await r.saveLayout('${job}',old,p);`)
  await click('.return-btn')
  await wait(`location.hash===${JSON.stringify(href(job))} && document.querySelector('.audit-floor-name')?.textContent==='Updated Main'`)
  assert.deepEqual(await titles(), ['Updated Main', 'Lower Level', 'Guest Suite / Addition', 'Loft Studio', 'Attic Storage (Empty)', 'New Roof Deck'])
  await wait(`!!document.querySelectorAll('img.audit-floor-image')[1] && !!document.querySelector('.audit-floor-grid > .audit-floor-tile img')`)
  assert.equal(await evaluate(`fetch(document.querySelector('.audit-floor-grid > .audit-floor-tile img').src).then(r=>r.text()).then(t=>t.toLowerCase().includes('updated drawing'))`), true)
  const refreshed = await floorScenes()
  assert.notEqual(refreshed[1].transform, scenes[1].transform, 'A change on the roof deck must reframe the unchanged basement')
  assert.equal(refreshed[0].transform, refreshed[1].transform)
  await go(href(empty))
  await wait(`document.querySelector('.audit-layout-empty')?.textContent.includes('No Home Layout Yet')`)
  assert.deepEqual(await titles(), [])
  assert.equal(await evaluate(`document.querySelector('.audit-layout-actions button:nth-child(2)').disabled`), true)
  assert.equal(await evaluate(`document.querySelector('.audit-model-tile') === null`), true)
  assert.equal(await evaluate(`document.querySelectorAll('iframe.audit-floor-render-frame').length`), 0)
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
  assert.equal(await evaluate(`document.querySelector('.audit-layout-actions button:nth-child(2)').disabled`), true)
  assert.equal(await evaluate(`document.querySelector('.audit-model-tile') === null`), true)
  assert.deepEqual(failures, [])
  console.log('PASS: saved floor previews, export style, navigation, revision refresh, isolation, enlargement and eight tablet layouts.')
} finally { await close() }
