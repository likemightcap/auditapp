// Run with the disposable Chrome and Vite servers used by runModel3dBrowser.
import assert from 'node:assert/strict'
import { connectDesignBrowser, origin } from './helpers/designBrowser.mjs'
const { send, evaluate, wait, click, viewport, close, failures } = await connectDesignBrowser()
const visible = (selector) => wait(`Boolean(document.querySelector(${JSON.stringify(selector)}))`)
const choose = async (name) => {
  const selector = `.tool-btn[aria-label="${name}"]`
  await evaluate(`document.querySelector('${selector}').scrollIntoView({block:"nearest"})`)
  await click(selector)
  await visible('.tool-btn.active[aria-label="' + name + '"]')
}
const area = () => evaluate("document.querySelector('.quick-summary strong').textContent")
async function gesture(x, y, X = x, Y = y) {
  const start = { x, y, button: 'left', clickCount: 1 }
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', ...start })
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: X, y: Y, buttons: 1 })
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...start, x: X, y: Y })
  await evaluate('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true))))')
}
try {
  await send('Runtime.enable')
  await viewport(1024, 768)
  await send('Page.navigate', { url: origin + '/index.html' })
  await visible('.create-layout-btn')
  await click('.create-layout-btn')
  await visible('#projectName')
  await evaluate("document.querySelector('#projectName').focus()")
  await send('Input.insertText', { text: 'Drawing test' })
  await click('.text-modal .okay')
  await wait("!document.querySelector('.create-layout-btn')")
  const empty = await area()
  await choose('Line')
  await gesture(445, 210)
  await gesture(517, 210, 720, 210)
  await gesture(720, 433)
  await visible('.map-entity-line')
  assert.equal(await area(), empty)
  await gesture(445, 210)
  await visible('.map-entity-rectangle polygon')
  const filled = await area()
  assert.notEqual(filled, empty)
  await choose('Pencil')
  await gesture(464, 469, 544, 493)
  await visible('.map-entity-pencil')
  await choose('Stairs')
  await gesture(656, 290)
  await gesture(608, 290)
  assert.equal(await evaluate("document.querySelectorAll('.map-entity-stairs').length"), 2)
  assert.equal(await area(), filled)
  await click('.options-title button')
  await gesture(656, 290)
  await visible('.modal-panel-docked .measure')
  await click('.measure button:last-child')
  assert.equal(await evaluate("document.querySelector('.measure input').value"), '4')
  await click('.modal-panel-docked .tool-action:last-child')
  await click('.sidebar-collapse-btn')
  await choose('Window')
  await visible('.collapsed-config')
  assert.equal(await evaluate("document.querySelector('.collapsed-config').offsetWidth"), 280)
  await click('.options-title button')
  await click('.files-toggle')
  await visible('[aria-label="Export PDF"]')
  assert.deepEqual(failures, [])
  console.log(
    'PASS: grid path, closure, freehand, repeated placement, live sizing, collapsed panel and files.',
  )
} finally {
  await close()
}
