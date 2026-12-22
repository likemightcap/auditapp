// Uses a standalone in-memory map on the disposable design browser.
import assert from 'node:assert/strict'
import { connectDesignBrowser, origin } from './helpers/designBrowser.mjs'
import { zoneStyle } from '../src/domain/hvac/zones.ts'

const { send, evaluate, wait, click, viewport, close, failures } = await connectDesignBrowser()
const visible = (selector) => wait(`!!document.querySelector(${JSON.stringify(selector)})`)
const marker = (number) => `.hz-marker[data-zone="${number}"]`
const editor = '.modal-panel-docked .open-zone-focus'
try {
  await send('Runtime.enable')
  await viewport(1024, 768)
  await send('Page.navigate', { url: origin + '/index.html' })
  await visible('.create-layout-btn')
  await evaluate(`(()=>{
    const input=document.querySelector('input[type=file]')
    const entities=['heater','condenser'].map((type,i)=>({type,id:type,x:6+i*18,y:6,width:2,height:2,rotation:0,label:'',metadata:{}}))
    entities.unshift({...entities[0],id:'room',type:'rectangle',x:0,y:0,width:32,height:20})
    const project={projectId:'markers',projectName:'Markers',address:'',orientation:'N',averageCeilingHeightFt:8,
      activeFloorId:'main',metadata:{},floors:[{id:'main',name:'1ST FLOOR',floorPreset:'FIRST_FLOOR',entities,wallPoints:[],wallSegments:[]}]}
    const dt=new DataTransfer()
    dt.items.add(new File([JSON.stringify(project)],'markers.json',{type:'application/json'}))
    input.files=dt.files
    input.dispatchEvent(new Event('change',{bubbles:true}))
  })()`)
  await visible('.map-entity-heater')
  await click('[title="Frame workspace"]')
  for (const [i, type] of ['heater', 'condenser'].entries()) {
    const n = i + 1
    await click('.map-entity-' + type)
    await visible(editor)
    await click('.modal-panel-docked .choices button:last-child')
    await visible(marker(n))
    await click(editor)
    await visible(`.hz-panel [role=tab]:nth-child(${n})[aria-selected=true]`)
    await visible(`.hz-focus ${marker(n)}`)
    await click('.hz-panel .cancel')
    await visible('.hz-indicators ' + marker(n))
    const colors = await evaluate(
      `[...document.querySelectorAll('${marker(n)} rect:last-of-type, ${marker(n)} circle')].map(e=>e.tagName==='circle'?e.getAttribute('fill'):e.getAttribute('stroke'))`,
    )
    assert.deepEqual(colors, [zoneStyle(n).color, zoneStyle(n).color])
  }
  await click('.map-entity-heater')
  await visible(editor)
  await click('.marker-zone-choice:nth-child(3)')
  await wait(`document.querySelectorAll('${marker(2)}').length===2`)
  await click('.modal-panel-docked .cancel')
  await visible(marker(1))
  await evaluate(`window.exportBadges = []
    window.addEventListener('message', async ({data}) => {
      if (data?.type !== 'layout-preview-result' || !data.image) return
      const svg = new DOMParser().parseFromString(await data.image.text(), 'image/svg+xml')
      window.exportBadges.push([...svg.querySelectorAll('.hz-marker')].map(el => el.dataset.zone))
    })`)
  await click('.files-toggle')
  await click('[aria-label="Export PDF"]')
  await wait('window.exportBadges.length === 1')
  assert.deepEqual(await evaluate('window.exportBadges[0]'), ['1', '2'])
  await evaluate(`[...document.querySelectorAll('.export-pdf-checkboxes label')]
    .find(label => label.textContent.includes('HIDE ZONES')).querySelector('input').click()`)
  await wait('window.exportBadges.length === 2')
  assert.deepEqual(await evaluate('window.exportBadges[1]'), [])
  assert.deepEqual(failures, [])
  console.log('PASS: marker colors, numbered outlines, zone focus and canceled reassignment.')
} finally {
  await close()
}
