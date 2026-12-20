import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { runBuildingBrowserChecks } from './helpers/buildingBrowserChecks.mjs'
import { runAtticBrowserChecks } from './helpers/atticBrowserChecks.mjs'

// Run against a disposable Chrome profile and the isolated Vite origin, never the review origin.
const origin = 'http://127.0.0.1:5193'
const target = await (await fetch(`http://127.0.0.1:9237/json/new?${encodeURIComponent(`${origin}/audit.html`)}`, { method: 'PUT' })).json()
const socket = new WebSocket(target.webSocketDebuggerUrl)
await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject })
let sequence = 0
const pending = new Map()
const failures = []
socket.onmessage = ({ data }) => {
  const message = JSON.parse(data)
  if (message.id) {
    const request = pending.get(message.id)
    if (!request) return
    clearTimeout(request.timer); pending.delete(message.id)
    if (message.error) request.reject(new Error(message.error.message))
    else request.resolve(message.result)
  } else if (message.method === 'Runtime.exceptionThrown') {
    failures.push(message.params.exceptionDetails.exception?.description ?? message.params.exceptionDetails.text)
  }
}
function send(method, params = {}) {
  const id = ++sequence
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { pending.delete(id); reject(new Error(`CDP timeout: ${method}`)) }, 15000)
    pending.set(id, { resolve, reject, timer })
    socket.send(JSON.stringify({ id, method, params }))
  })
}
async function evaluate(expression) {
  const result = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text)
  return result.result.value
}
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
async function wait(expression) {
  const end = Date.now() + 10000
  while (Date.now() < end) {
    try { if (await evaluate(expression)) return }
    catch (error) {
      if (!/context.*destroyed|Cannot find context/i.test(error.message)) throw error
    }
    await delay(50)
  }
  throw new Error(`Browser condition timed out: ${expression}`)
}
async function click(selector) {
  await wait(`(() => {
    const b=document.querySelector(${JSON.stringify(selector)});
    if (!b || b.disabled) return false;
    const r=b.getBoundingClientRect();
    return r.width>0 && r.height>0 && b.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
  })()`)
  const point = await evaluate(`(() => {
    const button = document.querySelector(${JSON.stringify(selector)}), r = button.getBoundingClientRect();
    const x = r.x + r.width / 2, y = r.y + r.height / 2;
    if (!button.contains(document.elementFromPoint(x,y))) throw new Error('Control is obscured: ' + ${JSON.stringify(selector)});
    return {x,y};
  })()`)
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...point })
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', ...point, button: 'left', clickCount: 1 })
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...point, button: 'left', clickCount: 1 })
}
async function navigate(path, ready) {
  await send('Page.navigate', { url: `${origin}/${path}` })
  await wait(`location.href === ${JSON.stringify(`${origin}/${path}`)} && Boolean(document.querySelector(${JSON.stringify(ready)}))`)
}
async function viewport(width, height) {
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false })
  await delay(120)
}
const saved = () => wait(`document.querySelector('[aria-label="Layout: Saved locally. Save details"]') !== null`)
const record = (id = 'phase5b-browser-a') => evaluate(`import('/tests/helpers/jobLayout.browser.ts').then(m=>m.readLayoutJob(${JSON.stringify(id)}))`)
async function screenshot(name, directory = process.env.LAYOUT_SCREENSHOTS) {
  if (!directory) return
  const { data } = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false })
  await writeFile(join(directory, name), Buffer.from(data, 'base64'))
}

try {
  await send('Runtime.enable'); await send('Page.enable')
  await viewport(1024, 768)
  await navigate('audit.html', '.audit-shell')
  // Development module URLs are not content-hashed; discard only this test origin's stale PWA cache.
  await evaluate(`(async () => {
    if(location.origin!=='http://127.0.0.1:5193')throw new Error('Unsafe test origin');
    for(const registration of await navigator.serviceWorker.getRegistrations())await registration.unregister();
    for(const key of await caches.keys())if(key.startsWith('audit-app-'))await caches.delete(key);
  })()`)
  await navigate('audit.html', '.audit-shell')
  await evaluate(`import('/tests/helpers/jobLayout.browser.ts').then(m=>m.seedLayoutJobs())`)
  await navigate('audit.html#/jobs/phase5b-browser-a/job', '[data-subsection="property"]')
  await click('[data-subsection="property"]')
  await evaluate(`document.querySelector('[data-field-id="/property/city"] input').select()`)
  await send('Input.insertText', { text: 'Princeton' })
  await click('[aria-label="Open job layout"]')
  await wait(`document.querySelector('.create-layout-btn') !== null`)
  await click('.create-layout-btn')
  assert.deepEqual(await evaluate(`({label:document.querySelector('#projectName').value, readOnly:document.querySelector('#projectName').readOnly})`),
    { label: '100 Integration Avenue-Princeton-NJ', readOnly: true })
  await click('.text-modal .okay')
  await saved()
  await click('.tool-group-with-overlay .tool-btn:nth-child(2)')
  const box = await evaluate(`(() => { const r=document.querySelector('svg.workspace').getBoundingClientRect();return {x:r.x,y:r.y}; })()`)
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: box.x + 150, y: box.y + 150 })
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: box.x + 150, y: box.y + 150, button: 'left', clickCount: 1 })
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: box.x + 300, y: box.y + 280, button: 'left', buttons: 1 })
  await delay(450)
  assert.equal((await record()).layout.project.floors[0].entities.length, 0, 'Pointer preview was persisted')
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: box.x + 300, y: box.y + 280, button: 'left', clickCount: 1 })
  await saved()
  assert.equal((await record()).layout.project.floors[0].entities.length, 1)

  const measurementCheck = await evaluate(`(async () => {
    const [{IndexedDbAuditRepository}, bridge, {calculateProjectMetrics}, {createMeasurementSettings}] = await Promise.all([
      import('/src/repositories/IndexedDbAuditRepository.ts'), import('/src/measurements/MeasurementBridge.ts'),
      import('/src/utils/calculations.ts'), import('/src/measurements/model.ts'),
    ]);
    const repo=new IndexedDbAuditRepository(), id='phase5b-browser-a';
    try {
      const layout=await repo.getLayout(id), initial=await bridge.readJobMeasurements(repo,id);
      const expected=calculateProjectMetrics(layout.project).conditionedAreaFt2;
      const job=await repo.get(id);
      const saved=await repo.save(bridge.withConditionedAreaOverride(job,{state:'answered',value:{kind:'exact',value:expected+25,unit:'sq_ft'},provenance:null}));
      const settings=createMeasurementSettings(); settings.overrides.FLAT={state:'unknown',reason:'Not inspected'};
      await repo.saveMeasurementSettings(id,null,settings);
      const manual=await bridge.readJobMeasurements(repo,id);
      await repo.save(bridge.withConditionedAreaOverride(saved,bridge.restoreLayoutValue()));
      const automatic=await bridge.readJobMeasurements(repo,id);
      return {expected, initial:initial.conditionedArea.effective.value.value, manual:manual.conditionedArea.effective.value.value,
        difference:manual.conditionedArea.discrepancy.difference, severity:manual.conditionedArea.discrepancy.severity,
        restored:automatic.conditionedArea.effective.value.value, attic:automatic.attic.FLAT.effective.state,
        revisionUnchanged:automatic.map.source.layoutRevision===layout.revision};
    } finally {repo.close();}
  })()`)
  assert.ok(measurementCheck.expected > 0)
  assert.equal(measurementCheck.initial, measurementCheck.expected)
  assert.equal(measurementCheck.manual, measurementCheck.expected + 25)
  assert.equal(measurementCheck.difference, 25)
  assert.equal(measurementCheck.severity, 'information')
  assert.equal(measurementCheck.restored, measurementCheck.expected)
  assert.equal(measurementCheck.attic, 'unknown')
  assert.equal(measurementCheck.revisionUnchanged, true)

  const mapChecks = []
  for (const [width, height] of [[1024,768], [768,1024], [1180,820], [820,1180]]) {
    await viewport(width, height)
    for (const collapsed of [false, true]) {
      if (await evaluate(`document.querySelector('.left-toolbar').classList.contains('collapsed') !== ${collapsed}`)) {
        await click('.sidebar-collapse-btn'); await delay(120)
      }
      const state = await evaluate(`(() => {
        const h=document.querySelector('.stage-header'), b=document.querySelector('.return-btn'), r=b.getBoundingClientRect();
        return {size:[innerWidth,innerHeight], overflow:h.scrollWidth>h.clientWidth+1,
          documentOverflow:document.documentElement.scrollWidth>innerWidth||document.documentElement.scrollHeight>innerHeight,
          returnVisible:r.bottom<=innerHeight && b.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))};
      })()`)
      assert.equal(state.overflow, false); assert.equal(state.documentOverflow, false); assert.equal(state.returnVisible, true)
      mapChecks.push({ ...state, collapsed })
    }
  }
  await viewport(1024, 768)
  await screenshot('phase-5b-map-landscape.png')
  // This is a real pointer click on the collapsed rail, not DOM activation.
  await click('.return-btn')
  await wait(`document.querySelector('[data-subsection="property"][aria-selected="true"]') !== null`)
  assert.equal((await record()).job.property.city.value, 'Princeton')

  const history = await send('Page.getNavigationHistory')
  await send('Page.navigateToHistoryEntry', { entryId: history.entries[history.currentIndex - 1].id })
  await saved()
  assert.equal((await record()).layout.project.floors[0].entities.length, 1)
  await send('Page.navigateToHistoryEntry', { entryId: history.entries[history.currentIndex].id })
  await wait(`document.querySelector('[aria-label="Open job layout"]') !== null && document.querySelector('.audit-layout-transition') === null`)
  await click('[data-subsection="property"]')

  const auditChecks = []
  for (const [width,height] of [[1024,768],[768,1024],[1180,820],[820,1180],[768,360],[390,360],[390,844],[1440,900]]) {
    await viewport(width,height)
    for (const collapsed of width > 600 ? [false,true] : [true]) {
      if (width > 600 && await evaluate(`document.querySelector('.audit-shell').dataset.sidebarCollapsed !== '${collapsed}'`)) {
        await click('.audit-sidebar-toggle'); await delay(160)
      }
      await evaluate(`import('/tests/helpers/subsectionChecks.browser.mjs').then(m=>m.checkSubsectionAccess())`)
      const state = await evaluate(`(() => {
        const panel=document.querySelector('.audit-info-body').getBoundingClientRect();
        const tabs=[...document.querySelectorAll('[role="tab"][aria-selected="true"]')].map(e=>e.getBoundingClientRect());
        const shortcut=document.querySelector('[aria-label="Open job layout"]').getBoundingClientRect();
        return {size:[innerWidth,innerHeight], panelHeight:panel.height,
          tabsVisible:tabs.every(r=>r.x>=0&&r.right<=innerWidth+1&&r.bottom<=innerHeight&&r.height>=44),
          shortcutVisible:shortcut.bottom<=innerHeight&&shortcut.right<=innerWidth,
          documentOverflow:document.documentElement.scrollWidth>innerWidth||document.documentElement.scrollHeight>innerHeight};
      })()`)
      assert.equal(state.tabsVisible, true); assert.equal(state.shortcutVisible, true)
      assert.equal(state.documentOverflow, false); assert.ok(state.panelHeight >= 60, JSON.stringify({ ...state, collapsed }))
      auditChecks.push({ ...state, collapsed })
    }
  }
  await viewport(768,1024)
  await screenshot('phase-5b-audit-portrait.png')
  for (const width of [768,390]) {
    await viewport(width,844)
    await evaluate(`document.querySelector('[data-field-id="/property/postalCode"] input').focus()`)
    await viewport(width,360)
    const visible = await evaluate(`(() => {
      const field=document.activeElement.getBoundingClientRect(), panel=document.querySelector('.audit-info-body').getBoundingClientRect();
      return field.top>=panel.top-1 && field.bottom<=panel.bottom+1 && field.height>=44;
    })()`)
    assert.equal(visible, true, 'Keyboard viewport clipped the focused input')
  }
  await viewport(1024,768)
  for (const section of ['', 'job', 'building', 'envelope', 'hvac-dhw', 'testing', 'layout', 'review']) {
    const path = `audit.html#/jobs/phase5b-browser-a${section ? `/${section}` : ''}`
    if (section) await navigate(path, '[aria-label="Open job layout"]')
    else {
      await send('Page.navigate', { url: `${origin}/${path}` })
      await wait(`location.hash.startsWith('#/jobs/phase5b-browser-a/') && document.querySelector('[aria-label="Open job layout"]')!==null`)
    }
    const returnUrl = await evaluate('location.href')
    await click('[aria-label="Open job layout"]')
    await saved()
    await click('.return-btn')
    await wait(`location.href === ${JSON.stringify(returnUrl)} && document.querySelector('[aria-label="Open job layout"]') !== null`)
  }
  await navigate('audit.html#/jobs/phase5b-browser-b/building', '[aria-label="Open job layout"]')
  await click('.audit-workflow-step[href$="/layout"]')
  await wait(`location.hash.endsWith('/layout') && document.querySelector('.audit-layout-empty')?.textContent.includes('No Home Layout Yet')`)
  await click('.audit-layout-actions button:first-child')
  await wait(`document.querySelector('.create-layout-btn') !== null`)
  assert.equal((await record('phase5b-browser-b')).layout, null)
  await click('.quick-summary')
  await wait("document.querySelector('.details-modal-project-name')!==null")
  assert.equal(await evaluate(`document.querySelector('.details-modal-project-name').textContent`), '101 Integration Avenue-Trenton-NJ')
  await evaluate("document.querySelector('.details-breakdown-modal .cancel').scrollIntoView({block:'center'})")
  await click('.details-breakdown-modal .cancel')
  await click('.return-btn')
  await wait(`location.hash.endsWith('/layout') && document.querySelector('.audit-layout-overview') !== null`)

  await navigate('index.html#/audit-layout/missing-layout-job', '.text-modal')
  await wait(`document.body.textContent.includes('does not exist')`)
  assert.equal(await evaluate(`document.querySelector('svg.workspace') === null`), true)
  await navigate('index.html#/audit-layout/%', '.text-modal')
  assert.equal(await evaluate(`document.querySelector('svg.workspace') === null`), true)
  await navigate('index.html', '.create-layout-btn')
  assert.equal(await evaluate(`document.querySelector('.create-layout-btn').textContent`), 'CREATE NEW LAYOUT')
  assert.equal(await evaluate(`document.querySelector('[aria-label^="Layout:"]') === null`), true)
  await click('.create-layout-btn')
  assert.equal(await evaluate(`document.querySelector('#projectName').readOnly`), false)
  assert.equal(await evaluate(`document.body.textContent.includes('PRESET:')`), true)
  await navigate('audit.html', '.audit-shell')
  await evaluate(`import('/tests/helpers/jobLayout.browser.ts').then(m=>m.cleanupLayoutJobs())`)
  const buildingChecks = await runBuildingBrowserChecks({ evaluate, wait, click, send, navigate, viewport, screenshot })
  const atticChecks = await runAtticBrowserChecks({ evaluate, wait, click, send, navigate, viewport, screenshot })
  assert.deepEqual(failures, [], 'Browser runtime exceptions')
  console.log(JSON.stringify({ result: 'PASS', measurementCheck, mapChecks, auditChecks, buildingChecks, atticChecks, checks: [
    'focused audit save', 'canonical read-only Job', 'pointer preview exclusion', 'committed rectangle autosave',
    'collapsed native Return', 'subsection restoration', 'browser Back/Forward', 'all eight active-job shortcut destinations',
    'focused keyboard fields', 'two-job isolation', 'missing/malformed context', 'standalone compatibility',
  ] }, null, 2))
} finally {
  socket.close()
  await fetch(`http://127.0.0.1:9237/json/close/${target.id}`)
}
