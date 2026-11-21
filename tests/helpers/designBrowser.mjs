import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

export const origin = 'http://127.0.0.1:5193'
export const delay = ms => new Promise(resolve => setTimeout(resolve, ms))

export async function connectDesignBrowser() {
  const target = await (await fetch(`http://127.0.0.1:9237/json/new?${encodeURIComponent(`${origin}/audit.html`)}`, { method: 'PUT' })).json()
  const socket = new WebSocket(target.webSocketDebuggerUrl)
  await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject })
  let sequence = 0
  const pending = new Map()
  const failures = []
  socket.onmessage = ({ data }) => {
    const message = JSON.parse(data)
    if (message.method === 'Runtime.exceptionThrown') failures.push(message.params.exceptionDetails.exception?.description ?? message.params.exceptionDetails.text)
    const task = pending.get(message.id)
    if (!task) return
    clearTimeout(task.timer); pending.delete(message.id)
    if (message.error) task.reject(new Error(message.error.message))
    else task.resolve(message.result)
  }
  function send(method, params = {}) {
    return new Promise((resolve, reject) => {
      const id = ++sequence
      const timer = setTimeout(() => { pending.delete(id); reject(new Error(`CDP timeout: ${method}`)) }, 15000)
      pending.set(id, { resolve, reject, timer })
      socket.send(JSON.stringify({ id, method, params }))
    })
  }
  async function evaluate(expression) {
    const result = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text)
    return result.result.value
  }
  async function wait(expression) {
    for (let attempt = 0; attempt < 160; attempt++) {
      if (await evaluate(expression)) return
      await delay(50)
    }
    throw new Error(`Timed out: ${expression}`)
  }
  async function click(selector) {
    const point = await evaluate(`(() => {
      const item=document.querySelector(${JSON.stringify(selector)});
      if(!item || item.disabled)throw new Error('Missing/disabled control: '+${JSON.stringify(selector)});
      const r=item.getBoundingClientRect(), x=r.x+r.width/2, y=r.y+r.height/2;
      if(!item.contains(document.elementFromPoint(x,y)))throw new Error('Obscured control: '+${JSON.stringify(selector)});
      return {x,y};
    })()`)
    await send('Input.dispatchMouseEvent', { type: 'mousePressed', ...point, button: 'left', clickCount: 1 })
    await send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...point, button: 'left', clickCount: 1 })
  }
  async function viewport(width, height) {
    await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false })
    await delay(150)
  }
  async function screenshot(name) {
    if (!process.env.DESIGN_SCREENSHOTS) return
    await mkdir(process.env.DESIGN_SCREENSHOTS, { recursive: true })
    const { data } = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false })
    await writeFile(join(process.env.DESIGN_SCREENSHOTS, name), Buffer.from(data, 'base64'))
  }
  async function close() {
    socket.close()
    await fetch(`http://127.0.0.1:9237/json/close/${target.id}`)
  }
  // Map regression tests install the PWA; unversioned development modules must stay current here.
  await send('Network.enable')
  await send('Network.setBypassServiceWorker', { bypass: true })
  await send('Network.setCacheDisabled', { cacheDisabled: true })
  await send('Page.reload', { ignoreCache: true })
  return { send, evaluate, wait, click, viewport, screenshot, close, failures }
}
