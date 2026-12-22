// Same isolated Vite origin and disposable browser as runLayoutOverviewBrowser.
// No saved house or external fixture is required.
import assert from 'node:assert/strict'
import { connectDesignBrowser, origin } from './helpers/designBrowser.mjs'

const { send, evaluate, wait, click, viewport, close, failures } = await connectDesignBrowser()
const fixture = "import('/tests/helpers/jobLayout.browser.ts')"
const read = () => evaluate(`${fixture}.then(async m=>(await m.readLayoutJob('phase5b-browser-a')).layout)`)
const visible = (selector) => wait(`document.querySelector(${JSON.stringify(selector)})!==null`)
const saved = () => visible('[aria-label="Layout: Saved locally. Save details"]')

async function draw(x, y, width, height) {
  await click('.tool-group-with-overlay .tool-btn:nth-child(2)')
  const [left, top] = await evaluate(`(() => {
    const r=document.querySelector('svg.workspace').getBoundingClientRect()
    return [r.left,r.top]
  })()`)
  const a = { x: x + left, y: y + top, button: 'left' }
  const b = { x: a.x + width, y: a.y + height, button: 'left' }
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...a })
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', ...a, clickCount: 1 })
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...b, buttons: 1 })
  await evaluate('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true))))')
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...b, clickCount: 1 })
  await saved()
}

async function openModel() {
  await visible('.model-toggle:enabled')
  await click('.model-toggle')
  await visible('dialog.model-view iframe')
  // Inspect the actual portable document passed to the cross-origin viewer.
  // Parse it inertly. Do not evaluate any project-supplied name or label.
  return evaluate(`(() => {
    const html=document.querySelector('.model-view iframe').srcdoc
    const doc=new DOMParser().parseFromString(html,'text/html')
    const payload=JSON.parse(doc.scripts[0].textContent.replace(/^[^=]*=/,'').trim())
    return { area:payload.data.area, groups:payload.data.layers.map(l=>l.name),
      house:payload.house.slice(0,5), thermal:payload.thermal.slice(0,5),
      images:payload.plans.map(p=>p.startsWith('data:image/svg+xml')),
      palette:payload.plans.every(p=>{
        const svg = new DOMParser().parseFromString(atob(p.split(',')[1]),'image/svg+xml')
        return svg.documentElement.dataset.planTheme==='light' && !svg.querySelector('line[data-export-grid]') && svg.querySelector('style').textContent.includes('--plan-paper')
      }),
      controls:['returnJob','world','modes','layerList','plans','notes','downloads'].every(id=>doc.getElementById(id)) }
  })()`)
}

async function back() {
  await send('Input.dispatchKeyEvent', {
    type: 'keyDown',
    code: 'Escape',
    key: 'Escape',
    windowsVirtualKeyCode: 27,
  })
  await send('Input.dispatchKeyEvent', {
    type: 'keyUp',
    code: 'Escape',
    key: 'Escape',
    windowsVirtualKeyCode: 27,
  })
  await wait('!document.querySelector("dialog.model-view")')
}

try {
  await send('Runtime.enable')
  await send('Page.enable')
  await viewport(1024, 768)
  await visible('.audit-shell')
  await evaluate(`${fixture}.then(m=>m.seedLayoutJobs())`)
  await send('Page.navigate', { url: origin + '/audit.html#/jobs/phase5b-browser-a/job' })
  await visible('[data-subsection="property"]')
  await click('[aria-label="Open job layout"]')
  await visible('.create-layout-btn')
  await click('.create-layout-btn')
  await click('.text-modal .okay')
  await saved()
  assert.ok(await evaluate('document.querySelector(".model-toggle").disabled'))
  await draw(120, 130, 185, 150)
  const first = await read()
  const viewer = await openModel()
  assert.equal(viewer.controls, true)
  assert.equal(viewer.palette, true)
  // Switch into tablet emulation with the viewer already open, as in DevTools.
  await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 })
  for (const [width, height] of [
    [768, 1024],
    [820, 1180],
    [1180, 820],
    [1024, 1366],
    [1366, 1024],
    [1024, 768],
  ]) {
    await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 2, mobile: true })
    await wait(`document.body.classList.contains('force-landscape-portrait') === ${height > width}`)
    await wait(`window.visualViewport.width===${width} && window.visualViewport.height===${height}`)
    const frame = await evaluate(`(() => {
      const f=document.querySelector('dialog.model-view iframe')
      const b=f.getBoundingClientRect()
      return [b.x,b.y,b.width,b.height,f.clientWidth,f.clientHeight]
    })()`)
    assert.deepEqual(frame, [0, 0, width, height, Math.max(width, height), Math.min(width, height)])
  }
  await send('Emulation.setTouchEmulationEnabled', { enabled: false })
  await viewport(1024, 768)
  await wait(`!document.body.classList.contains('force-landscape-device')`)
  assert.deepEqual(viewer.groups, ['Roof', 'First floor'])
  assert.deepEqual(viewer.images, [true])
  assert.equal(viewer.house, 'Z2xUR')
  assert.equal(viewer.thermal, 'Z2xUR')
  await back()
  assert.deepEqual(await read(), first)
  await draw(370, 130, 120, 90)
  const edited = await openModel()
  assert.notEqual(edited.area, viewer.area)
  await back()
  await click('.header-actions button:nth-last-child(2)')
  await saved()
  const undone = await openModel()
  assert.equal(undone.area, viewer.area)
  await back()
  await click('.return-btn')
  await visible('[data-subsection="property"]')
  await click('.audit-workflow-step[href$="/layout"]')
  await visible('.audit-model-image[src^="blob:"]')
  const savedLayout = await read()
  await send('Page.addScriptToEvaluateOnNewDocument', {
    source: `document.addEventListener('load', event => {
      if (event.target.matches?.('dialog.model-view iframe')) event.target.dataset.loaded = 'true'
    }, true)`,
  })
  await click('.audit-layout-actions button:nth-child(2)')
  await visible('dialog.model-view iframe[data-loaded="true"]')
  // The sandbox runs in a separate process. Hit Return to Job in the
  // bottom-left of the 1024 x 768 viewer using real input events.
  assert.equal(await evaluate('location.search'), '')
  const point = { x: 120, y: 732, button: 'left', clickCount: 1 }
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', ...point })
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...point })
  await visible('.audit-model-open')
  assert.equal(await evaluate('location.hash'), '#/jobs/phase5b-browser-a/layout')
  assert.deepEqual(await read(), savedLayout)
  assert.deepEqual(failures, [])
  console.log(
    'PASS: linked job, viewer, plans, model groups, GLBs, edits, undo, tablet switching, 3D shortcut, job return and unchanged revision.',
  )
} finally {
  await evaluate(`${fixture}.then(m=>m.cleanupLayoutJobs())`).finally(close)
}
