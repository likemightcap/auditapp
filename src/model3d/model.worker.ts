import type { Project } from '../types.ts'
import type { Construction } from './construction.ts'
import { buildModel } from './model.ts'

self.onmessage = ({ data }: MessageEvent<{ project: Project; construction?: Construction }>) => {
  try {
    const result = buildModel(data.project, data.construction)
    const transfer = result.thermal ? [result.house, result.thermal] : [result.house]
    self.postMessage(result, { transfer })
  } catch (error) {
    self.postMessage({ error: error instanceof Error ? error.message : 'Unable to model this layout.' })
  }
}
