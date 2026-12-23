import workerUrl from 'tesseract.js/dist/worker.min.js?url'
import simdCoreUrl from 'tesseract.js-core/tesseract-core-simd-lstm.wasm.js?url'
import plainCoreUrl from 'tesseract.js-core/tesseract-core-lstm.wasm.js?url'
import englishUrl from '@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz?url'
import { mergeReadings, parseNameplate, type Reading, type TextLine } from '../../../domain/nameplate/parse'
import { flattenLight } from './enhance'

// A module that uses one SIMD instruction. iPadOS before 16.4 needs the plain engine.
const simd = () => WebAssembly.validate(new Uint8Array(
  [0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11]))
const coreUrl = () => simd() ? simdCoreUrl : plainCoreUrl
const local = (url: string) => new URL(url, document.baseURI).href

type Reply = { jobId: string; status: 'resolve' | 'reject' | 'progress'; data: unknown }
interface PageLine { text: string; confidence: number; bbox: NonNullable<TextLine['box']> }
interface Page { blocks: { paragraphs: { lines: PageLine[] }[] }[] | null }

// Talks to the Tesseract worker directly. The package's own wrapper cannot start from language data the app has
// already loaded, and never settles when the engine fails to start.
function startReader(onProgress: (share: number) => void) {
  const worker = new Worker(local(workerUrl))
  const jobs = new Map<string, { resolve: (value: unknown) => void; reject: (reason: Error) => void }>()
  const fail = (message: string) => {
    for (const job of jobs.values()) job.reject(new Error(message))
    jobs.clear()
  }
  worker.onerror = event => { event.preventDefault(); fail('The text reader could not start on this device.') }
  worker.onmessage = ({ data }: MessageEvent<Reply>) => {
    if (data.status === 'progress') {
      const step = data.data as { status?: string; progress?: number }
      if (step.status === 'recognizing text') onProgress(step.progress ?? 0)
      return
    }
    const job = jobs.get(data.jobId)
    jobs.delete(data.jobId)
    if (data.status === 'resolve') job?.resolve(data.data)
    else job?.reject(new Error(`The label could not be read: ${String(data.data)}`))
  }
  let count = 0
  return {
    run: (action: string, payload: object) => new Promise<unknown>((resolve, reject) => {
      const jobId = `nameplate-${++count}`
      jobs.set(jobId, { resolve, reject })
      worker.postMessage({ workerId: 'nameplate', jobId, action, payload })
    }),
    stop: () => { worker.terminate(); fail('Reading was stopped.') },
  }
}

export interface Recognition { readings: Reading[]; text: string; lines: number }

// Sparse text finds short labels scattered over a plate; a single block keeps labels and values on one line.
const passes = ['11', '6']

/** Reads a label on this device. The photo is never uploaded, and every file comes from this app. */
export async function recognizeLabel(canvas: HTMLCanvasElement, onProgress: (share: number) => void, signal: AbortSignal): Promise<Recognition> {
  signal.throwIfAborted()
  const context = canvas.getContext('2d', { willReadFrequently: true })
  if (!context) throw new Error('This browser cannot prepare the photo.')
  const flat = document.createElement('canvas')
  flat.width = canvas.width; flat.height = canvas.height
  const enhanced = new ImageData(canvas.width, canvas.height)
  enhanced.data.set(flattenLight(context.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height))
  flat.getContext('2d')!.putImageData(enhanced, 0, 0)
  const photo = await new Promise<Blob | null>(resolve => flat.toBlob(resolve, 'image/jpeg', 0.94))
  if (!photo) throw new Error('This browser cannot prepare the photo.')
  const image = new Uint8Array(await photo.arrayBuffer())

  const language = await fetch(local(englishUrl), { signal }).then(async response => {
    if (!response.ok) throw new Error('missing')
    return new Uint8Array(await response.arrayBuffer())
  }).catch(() => {
    signal.throwIfAborted()
    throw new Error('The text reader has not been saved for offline use yet. Connect once and try again, or enter the values by hand.')
  })
  let pass = 0
  const reader = startReader(share => onProgress((pass + share) / passes.length))
  signal.addEventListener('abort', reader.stop, { once: true })
  try {
    await reader.run('load', { options: { lstmOnly: true, corePath: local(coreUrl()), logging: false } })
    await reader.run('loadLanguage', { langs: [{ code: 'eng', data: language }], options: { cacheMethod: 'none', lstmOnly: true } })
    // Model and serial numbers are not dictionary words, so the word lists would only bend them.
    await reader.run('initialize', { langs: 'eng', oem: 1, config: { load_system_dawg: '0', load_freq_dawg: '0' } })
    const readings: Reading[][] = []
    let text = '', count = 0
    for (; pass < passes.length; pass++) {
      await reader.run('setParameters', { params: { tessedit_pageseg_mode: passes[pass], preserve_interword_spaces: '1', user_defined_dpi: '300' } })
      const page = await reader.run('recognize', { image, options: { rotateAuto: true }, output: { text: true, blocks: true } }) as Page
      const lines: TextLine[] = (page.blocks ?? []).flatMap(block => block.paragraphs.flatMap(paragraph => paragraph.lines))
        .map(line => ({ text: line.text.trim(), confidence: line.confidence, box: line.bbox }))
        .filter(line => line.text.length > 1 && line.confidence > 25)
      readings.push(parseNameplate(lines, new Date().getFullYear()))
      if (lines.length > count) { count = lines.length; text = lines.map(line => line.text).join('\n') }
    }
    return { readings: mergeReadings(readings), text, lines: count }
  } finally {
    signal.removeEventListener('abort', reader.stop)
    reader.stop()
  }
}

/** Keeps the reader available without a connection. About 7 MB, stored once by the service worker. */
export function warmLabelReader() {
  for (const url of [workerUrl, coreUrl(), englishUrl]) void fetch(local(url)).catch(() => {})
}
