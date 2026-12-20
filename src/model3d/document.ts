import template from 'virtual:home-layout-viewer'
import type { Project } from '../types'
import { FloorSceneClient } from '../layout-export/renderClient'
import { sortFloorsByPresetOrder } from '../constants/floors'
import type { buildModel } from './model'

type Result = ReturnType<typeof buildModel>

function generate(project: Project, signal: AbortSignal): Promise<Result> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./model.worker.ts', import.meta.url), { type: 'module' })
    const close = () => worker.terminate()
    signal.addEventListener(
      'abort',
      () => {
        close()
        reject(signal.reason)
      },
      { once: true },
    )
    worker.onerror = () => {
      close()
      reject(new Error('The model worker could not load. Reopen the viewer to try again.'))
    }
    worker.onmessage = ({ data }) => {
      close()
      if (data.error) reject(new Error(data.error))
      else resolve(data)
    }
    worker.postMessage(project)
  })
}

function encode(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(blob)
  })
}

async function renderPlans(project: Project, signal: AbortSignal) {
  const client = new FloorSceneClient('./index.html')
  const images: string[] = []
  signal.addEventListener('abort', () => client.close(), { once: true })
  try {
    let frame
    for (const floor of sortFloorsByPresetOrder(project.floors)) {
      signal.throwIfAborted()
      try {
        const output = await client.render(
          project,
          floor.id,
          {
            themePreset: 'standard',
            hueColor: null,
            hideGrid: false,
            hideLabels: false,
            hideLinearFeetMarkers: false,
            hideUtilities: false,
            hideZones: false,
          },
          frame,
        )
        frame = output.frame
        images.push(await encode(output.image))
      } catch {
        signal.throwIfAborted()
        // A preview failure should never block access to the models.
        images.push('')
        client.close()
      }
    }
  } finally {
    client.close()
  }
  return images
}

export async function modelDocument(project: Project, signal: AbortSignal) {
  signal.throwIfAborted()
  const [{ data, house, thermal }, plans] = await Promise.all([
    generate(project, signal),
    renderPlans(project, signal),
  ])
  if (plans.includes(''))
    data.warnings.push(
      'One or more plan previews were unavailable. Return to 2D to inspect the original drawing.',
    )
  const base64 = async (buffer: ArrayBuffer) => (await encode(new Blob([buffer]))).split(',')[1]
  const payload = { data, plans, house: await base64(house), thermal: thermal ? await base64(thermal) : null }
  // Names and labels are untrusted data, including in a standalone download.
  const json = JSON.stringify(payload).replaceAll('<', '\\u003c')
  return template.replace('__DATA__', () => json)
}
