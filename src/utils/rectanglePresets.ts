import type { MapEntity } from '../types'

export function isOpenSpace(entity: MapEntity): boolean {
  return entity.type === 'rectangle' && /^open\s+space$/i.test(entity.label.trim())
}

export function atticPresetFor(entity: MapEntity) {
  const type = entity.metadata.ceilingType
  if (type?.startsWith('sloped')) return 'SLOPE'
  if (type?.startsWith('cathedral') || type?.startsWith('cape-cod')) return 'VAULT'
  return 'FLAT'
}
