import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'

// Use a disposable Chrome profile on the isolated test origin, never an auditor's browser.
const origin = 'http://127.0.0.1:5193'
const target = await (await fetch(`http://127.0.0.1:9237/json/new?${encodeURIComponent(`${origin}/audit.html`)}`,
  { method: 'PUT' })).json()
const socket = new WebSocket(target.webSocketDebuggerUrl)
await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject })
let sequence = 0
const pending = new Map()
socket.onmessage = ({ data }) => {
  const message = JSON.parse(data)
  const task = pending.get(message.id)
  if (!task) return
  pending.delete(message.id)
  if (message.error) task.reject(new Error(message.error.message))
  else task.resolve(message.result)
}
function send(method, params = {}) {
  return new Promise((resolve, reject) => {
    const id = ++sequence
    pending.set(id, { resolve, reject })
    socket.send(JSON.stringify({ id, method, params }))
  })
}
async function evaluate(expression) {
  const response = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
  if (response.exceptionDetails) throw new Error(response.exceptionDetails.exception?.description ?? response.exceptionDetails.text)
  return response.result.value
}
async function waitFor(expression) {
  for (let attempt = 0; attempt < 120; attempt++) {
    if (await evaluate(expression)) return
    await new Promise(resolve => setTimeout(resolve, 75))
  }
  throw new Error(`Timed out: ${expression}`)
}
async function capture(name) {
  if (!process.env.ENVELOPE_SCREENSHOTS) return
  const { data } = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false })
  await writeFile(join(process.env.ENVELOPE_SCREENSHOTS, name), Buffer.from(data, 'base64'))
}
async function viewport(width, height) {
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false })
  await new Promise(resolve => setTimeout(resolve, 100))
  const result = await evaluate(`(() => {
    const tabs=document.querySelector('[role=tablist]'), dialog=document.querySelector('dialog[open]');
    const rectangle=dialog?.getBoundingClientRect();
    return {width:innerWidth,height:innerHeight,
      overflow:document.documentElement.scrollWidth>innerWidth||document.documentElement.scrollHeight>innerHeight,
      tabsOverflow:tabs?.scrollWidth>tabs?.clientWidth,
      dialogFits:!rectangle||(rectangle.width<=innerWidth&&rectangle.height<=innerHeight),
      modalScroll:!dialog||!!dialog.querySelector('.audit-attic-modal-body')};
  })()`)
  assert.deepEqual(result, { width, height, overflow: false, tabsOverflow: false,
    dialogFits: true, modalScroll: true })
}
async function tab(name) {
  await evaluate(`Array.from(document.querySelectorAll('[role=tab]'))
    .find(item=>item.querySelector(':scope > span')?.textContent?.trim()===${JSON.stringify(name)})?.click()`)
  await waitFor(`document.querySelector('[role=tab][aria-selected=true] > span')?.textContent?.trim()===${JSON.stringify(name)}`)
}
async function add(label) {
  const found = await evaluate(`(() => {
    const item=Array.from(document.querySelectorAll('[role=tabpanel] button'))
      .find(item=>item.textContent?.trim().toLowerCase().includes(${JSON.stringify(label.toLowerCase())}));
    item?.click(); return item?.outerHTML ?? 'not found';
  })()`)
  if (found === 'not found') throw new Error(`Missing ${label}: ${JSON.stringify(await evaluate(
    `Array.from(document.querySelectorAll('[role=tabpanel] button')).map(item=>item.textContent?.trim())`))}`)
  await waitFor(`document.querySelector('dialog[open]')!==null`)
}
async function close() {
  await evaluate(`document.querySelector('dialog[open] button[aria-label="Close without saving"]')?.click()`)
  await waitFor(`document.querySelector('dialog[open]')===null`)
}

try {
  await send('Page.enable')
  await send('Runtime.enable')
  await waitFor(`document.querySelector('.audit-shell')!==null`)
  const jobId = await evaluate(`(async () => {
    const [{createAuditJob,wallSchema,insulationSchema},{answered},{IndexedDbAuditRepository}]=await Promise.all([
      import('/src/domain/audit/model.ts'),import('/src/domain/audit/fields.ts'),
      import('/src/repositories/IndexedDbAuditRepository.ts')]);
    const draft=createAuditJob(), wall=wallSchema.create();
    wall.id=crypto.randomUUID();
    wall.system=answered('exterior_main'); wall.construction=answered('two_by_six');
    wall.framing.nominalSize=answered('two_by_four');
    for(let i=0;i<2;i++){const layer=insulationSchema.create();layer.id=crypto.randomUUID();wall.insulation.push(layer)}
    draft.envelope.walls.push(wall);
    const repository=new IndexedDbAuditRepository(), job=await repository.create(draft);
    await repository.saveLayout(job.id,null,{
      projectId:'refinement',projectName:'Refinement fixture',address:'',orientation:'S',
      activeFloorId:'first',averageCeilingHeightFt:8,metadata:{},
      floors:[{id:'first',name:'1ST FLOOR',floorPreset:'FIRST_FLOOR',unconditioned:false,
        entities:[{id:'w1',type:'window',x:0,y:0,width:3,height:4,rotation:0,label:'Window',metadata:{}},
          {id:'w2',type:'window',x:0,y:0,width:3,height:4,rotation:0,label:'Window',metadata:{}},
          {id:'s1',type:'skylight',x:0,y:0,width:2,height:2,rotation:0,label:'Skylight',metadata:{}},
          {id:'d1',type:'door',x:0,y:0,width:3,height:7,rotation:0,label:'Door',metadata:{}}],
        wallPoints:[],wallSegments:[]}]});
    repository.close();
    location.hash='#/jobs/'+job.id+'/envelope';
    return job.id;
  })()`)
  assert.ok(jobId)
  await waitFor(`document.querySelector('[aria-label="Attic entrances"]')!==null`)
  const viewports = [[1024, 768], [768, 1024], [1180, 820], [820, 1180]]
  for (const [section, label] of [
    ['Walls', 'add wall system'], ['Windows & Doors', 'add window system'],
    ['Floors', 'add floor assembly'], ['Foundations', 'add basement'],
  ]) {
    await tab(section)
    if (section === 'Walls') {
      await viewport(1024, 768)
      await capture('phase7b-refine-walls-landscape.png')
      await evaluate(`document.querySelector('[role=tabpanel] button.audit-attic-summary')?.click()`)
      await waitFor(`document.querySelector('dialog[open]')!==null`)
      assert.equal(await evaluate(`document.querySelectorAll('dialog[open] [data-field-id$="-material"]').length`), 2)
      assert.ok(await evaluate(`document.querySelector('dialog[open]')?.textContent?.includes('Previously recorded framing: 2x4')`))
      await close()
    }
    await add(label)
    const fields = await evaluate(`Array.from(document.querySelectorAll('dialog[open] [data-field-id]'))
      .map(item=>item.getAttribute('data-field-id'))`)
    assert.ok(!fields.some(field => field?.includes('location')), `${section}: unexpected location identifier`)
    assert.equal(await evaluate(`document.querySelectorAll('dialog[open] select[aria-label$=" observation"]').length`),
      0, `${section}: persistent observation dropdown`)
    if (section === 'Windows & Doors') {
      assert.deepEqual(fields.filter(field => field?.startsWith('opening-')),
        ['opening-glazing', 'opening-frame', 'opening-u', 'opening-shgc', 'opening-count', 'opening-notes'])
      assert.equal(await evaluate(`document.querySelector('dialog[open] [data-field-id="opening-count"] input')?.value`), '2')
      assert.ok(await evaluate(`document.querySelector('dialog[open]')?.textContent?.includes('From Home Layout · 2 windows')`))
    }
    if (section === 'Walls') {
      assert.deepEqual(fields.filter(field => field.startsWith('wall-')),
        ['wall-type', 'wall-construction', 'wall-siding', 'wall-area'])
      assert.equal(await evaluate(`document.querySelectorAll('dialog[open] [data-field-id$="-material"]').length`), 1)
      assert.equal(await evaluate(`document.querySelector('dialog[open]')?.textContent?.includes('Add cavity insulation')`), false)
    }
    for (const [width, height] of viewports) {
      await viewport(width, height)
      if (section === 'Windows & Doors' && width === 768) await capture('phase7b-refine-windows-portrait.png')
      if (section === 'Floors' && (width === 1024 || width === 768))
        await capture(`phase7b-final-floors-${width}x${height}.png`)
      if (section === 'Foundations' && (width === 1024 || width === 768))
        await capture(`phase7b-final-foundations-${width}x${height}.png`)
    }
    if (section === 'Foundations') {
      assert.equal(await evaluate(`document.querySelector('dialog[open]')?.textContent?.includes('Add basement wall insulation')`), false)
      assert.ok(await evaluate(`document.querySelector('dialog[open]')?.textContent?.includes('Add rim joist insulation')`))
      await evaluate(`Array.from(document.querySelectorAll('dialog[open] [role=group][aria-label="Wall finish / construction"] button'))
        .find(item=>item.textContent?.trim()==='Finished Wall With Insulation')?.click()`)
      await waitFor(`document.querySelector('dialog[open]')?.textContent?.includes('Add basement wall insulation')`)
      await viewport(820, 1180)
      await capture('phase7b-final-foundations-conditioned-820x1180.png')
    }
    if (section === 'Windows & Doors') {
      await evaluate(`Array.from(document.querySelectorAll('dialog[open] button'))
        .find(item=>item.textContent?.trim()==='Save system')?.click()`)
      await waitFor(`document.querySelector('dialog[open]')===null`)
      await add('add window system')
      assert.equal(await evaluate(`document.querySelector('dialog[open] [data-field-id="opening-count"] input')?.value`), '')
      await close()
      await add('add window system')
      await evaluate(`document.querySelector('dialog[open] [data-field-id="opening-count"] input')?.focus()`)
      await send('Input.insertText', { text: '1' })
      assert.equal(await evaluate(`document.querySelector('dialog[open] [data-field-id="opening-count"] input')?.value`), '1')
      await evaluate(`Array.from(document.querySelectorAll('dialog[open] button'))
        .find(item=>item.textContent?.trim()==='Save system')?.click()`)
      await waitFor(`document.querySelector('dialog[open]')===null`)
      assert.ok(await evaluate(`document.querySelector('[role=tabpanel]')?.textContent?.includes('Recorded: 3')`))
      await send('Page.reload')
      await waitFor(`document.querySelector('[data-subsection="openings"][aria-selected="true"]')!==null`)
      await waitFor(`document.querySelector('[role=tabpanel]')?.textContent?.includes('Recorded: 3')`)
    } else await close()
  }
  await tab('Attics & Ceilings')
  await add('add insulation area')
  assert.equal(await evaluate(`document.querySelector('dialog[open]')?.textContent?.includes('Add insulation layer')`), false)
  await close()
  console.log('PASS: refined Envelope forms, mapped counts, and four tablet viewports')
} finally {
  socket.close()
}
