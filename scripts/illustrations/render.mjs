// Usage: start Vite, open Chrome with --remote-debugging-port=9237, then
//   node scripts/illustrations/render.mjs [http://127.0.0.1:5193] [name,name]
// Writes WebP files used by the audit app. Nothing here ships in the build.
import { mkdir, writeFile } from 'node:fs/promises'

const origin = process.argv[2] ?? 'http://127.0.0.1:5193'
const only = process.argv[3]?.split(',')
const output = new URL('../../src/assets/illustrations/', import.meta.url)
const page = `${origin}/scripts/illustrations/studio.html?only=`
const target = await (await fetch(`http://127.0.0.1:9237/json/new?${encodeURIComponent(page)}`, { method: 'PUT' })).json()
const socket = new WebSocket(target.webSocketDebuggerUrl)
await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject })
let id = 0
const evaluate = expression => new Promise((resolve, reject) => {
  const request = ++id
  const listen = ({ data }) => {
    const message = JSON.parse(data)
    if (message.id !== request) return
    socket.removeEventListener('message', listen)
    const failure = message.error?.message ?? message.result.exceptionDetails?.exception?.description
    if (failure) reject(new Error(failure))
    else resolve(message.result.result.value)
  }
  socket.addEventListener('message', listen)
  socket.send(JSON.stringify({ id: request, method: 'Runtime.evaluate', params: { expression, returnByValue: true, awaitPromise: true } }))
})
try {
  for (let attempt = 0; attempt < 100 && !(await evaluate('typeof window.renderIllustration')).startsWith('function'); attempt++) {
    await new Promise(resolve => setTimeout(resolve, 100))
  }
  await mkdir(output, { recursive: true })
  let total = 0
  for (const name of only ?? await evaluate('window.names')) {
    const data = Buffer.from((await evaluate(`window.renderIllustration(${JSON.stringify(name)})`)).split(',')[1], 'base64')
    total += data.length
    await writeFile(new URL(`${name}.webp`, output), data)
  }
  console.log(`Rendered illustrations: ${Math.round(total / 1024)} KB`)
} finally {
  socket.close()
  await fetch(`http://127.0.0.1:9237/json/close/${target.id}`)
}
