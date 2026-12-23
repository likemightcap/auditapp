import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { PDFDocument } from 'pdf-lib'
import { connectDesignBrowser } from './helpers/designBrowser.mjs'

const { send, evaluate, wait, click, viewport, screenshot, close, failures } = await connectDesignBrowser()
const id = 'phase10-synthetic-report'
const target = '[aria-label="Report and completion actions"]'
try {
  await send('Runtime.enable')
  await wait(`Boolean(document.querySelector('.audit-shell'))`)
  await evaluate(`(async()=>{
    await import('/tests/helpers/designSystem.fixture.ts').then(m=>m.seedDesignPrototype('${id}'));
    const {IndexedDbAuditRepository}=await import('/src/repositories/IndexedDbAuditRepository.ts');
    const {answered}=await import('/src/domain/audit/fields.ts');
    const {blowerTestSchema,distributionSchema}=await import('/src/domain/audit/model.ts');
    const repo=new IndexedDbAuditRepository();
    try{
      const job=await repo.get('${id}');
      job.property.addressLine1=answered('100 West Henry Street');
      job.customer.owners[0].name=answered('Jordan Sample');
      job.building.homeType=answered('detached');
      job.household.occupants=answered(3);job.household.bedrooms=answered(4);job.household.bathrooms=answered(2.5);
      job.hvacSystems[0].name=answered('Basement furnace and central AC');
      job.hvacSystems[0].heating.afue=answered({kind:'exact',value:92,unit:'percent'});
      job.notes.general=answered('Synthetic demonstration only.\\nField visit documented insulation and equipment. Photographs are generated test images.');
      if(!job.testing.blowerTests.length){
        const test=blowerTestSchema.create();test.status='performed';test.date=answered('2026-11-17');
        test.pressure=answered({kind:'exact',value:50,unit:'pa'});
        test.airflow=answered({kind:'exact',value:1450,unit:'cfm'});
        test.volume=answered({kind:'exact',value:17000,unit:'cu_ft'});job.testing.blowerTests.push(test);
        const duct=distributionSchema.create();duct.name=answered('Supply and return system');duct.notes=answered('Supply trunk is accessible from the basement.');job.distributionSystems.push(duct);
      }
      await repo.save(job);
      const layout=await repo.getLayout(job.id);
      if(layout.project.floors.length===1){
        const base=layout.project.floors[0];
        layout.project.floors.push({...structuredClone(base),id:'upper',name:'Upper floor',floorPreset:'SECOND_FLOOR',
          entities:[{...structuredClone(base.entities[0]),id:'upper-footprint',x:10,y:5,width:24,height:25}]});
        await repo.saveLayout(job.id,layout,layout.project);
      }
      const scope={jobId:job.id,section:'building',subsectionId:'general'};
      if(!(await repo.listPhotos(scope)).length){
        const canvas=document.createElement('canvas');canvas.width=900;canvas.height=560;
        const ctx=canvas.getContext('2d');ctx.fillStyle='#d8e4ef';ctx.fillRect(0,0,900,560);
        ctx.fillStyle='#284664';ctx.fillRect(120,110,660,340);ctx.fillStyle='white';ctx.font='38px sans-serif';
        ctx.fillText('Synthetic field photo',255,300);
        const file=new File([await new Promise(resolve=>canvas.toBlob(resolve))],'Sample evidence.png',{type:'image/png'});
        await repo.importPhotos(scope,[file],'file-picker');
      }
    }finally{repo.close()}
    location.hash='#/jobs/${id}/review';
  })()`)
  await wait(`Boolean(document.querySelector('${target}'))`)
  for (const [width, height] of [[1180, 820], [1024, 768], [820, 1180], [768, 1024]]) {
    await viewport(width, height)
    assert.equal(await evaluate(`document.documentElement.scrollWidth<=innerWidth && document.documentElement.scrollHeight<=innerHeight &&
      [...document.querySelectorAll('${target} .audit-review-filters button')].every(e=>e.getBoundingClientRect().height>=44)`), true)
  }
  await viewport(1180, 820)
  await screenshot('review-actions.png')
  await wait(`Boolean(document.querySelector('.audit-report-photo-list input'))`)
  await evaluate(`document.querySelector('.audit-report-photo-list label').scrollIntoView({block:'center'})`)
  await click('.audit-report-photo-list label')
  assert.equal(await evaluate(`document.querySelector('.audit-report-photo-list input').checked`), true)
  await evaluate(`document.querySelector('${target} .audit-review-filters').scrollIntoView({block:'center'})`)
  await click(`${target} .audit-review-filters button`)
  await wait(`Boolean(document.querySelector('dialog[open] iframe[title="Generated Home Audit PDF"]'))`)
  const data = await evaluate(`(async()=>{
    const src=document.querySelector('dialog[open] iframe').src;
    const blob=await (await fetch(src)).blob();
    return new Promise(resolve=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.readAsDataURL(blob)});
  })()`)
  const bytes = Buffer.from(data.split(',')[1], 'base64')
  const pdf = await PDFDocument.load(bytes)
  assert.ok(pdf.getPageCount() >= 4)
  assert.ok(pdf.getPages().some(page => page.getWidth() === 792))
  if (process.env.DESIGN_SCREENSHOTS) {
    await mkdir(process.env.DESIGN_SCREENSHOTS, { recursive: true })
    await writeFile(join(process.env.DESIGN_SCREENSHOTS, 'sample-home-audit.pdf'), bytes)
  }
  await click('dialog[open] footer button')
  await wait(`!document.querySelector('dialog[open]')`)
  await evaluate(`window.reportDownloads=[];const original=HTMLAnchorElement.prototype.click;
    HTMLAnchorElement.prototype.click=function(...args){if(this.download){
      window.reportDownloads.push({name:this.download,url:this.href,header:fetch(this.href).then(r=>r.text()).then(t=>t.slice(0,5)).catch(String)})
    }else return original.apply(this,args)}`)
  for (const count of [1, 2]) {
    await click(`${target} .audit-review-filters button:nth-child(2)`)
    await wait(`window.reportDownloads.length===${count}`)
    assert.deepEqual(await evaluate(`Promise.all(window.reportDownloads.map(async d=>[d.name.startsWith('Home-Audit_100-West-Henry-Street_'),await d.header]))`),
      Array.from({length:count},()=>[true,'%PDF-']))
  }
  assert.equal(await evaluate(`new Set(window.reportDownloads.map(d=>d.url)).size`), 2)
  assert.deepEqual(failures, [])
  console.log(`PASS: four tablet viewports, assigned photo selection, ${pdf.getPageCount()}-page PDF preview and Save action`)
} finally { await close() }
