import type { EntityType, ToolId } from '../types'

export type UtilityToolId = Extract<ToolId, 'condenser' | 'heater' | 'dhw' | 'gas' | 'electric' | 'other'>
export type UtilityEntityType = Extract<EntityType, UtilityToolId>

const UTILITY_TOOL_IDS: UtilityToolId[] = ['condenser', 'heater', 'dhw', 'gas', 'electric', 'other']

// Preserve the original artwork's intrinsic viewboxes in both the palette and the map.
function icon(w: number, h: number, body: string) {
  return (
    'data:image/svg+xml;charset=utf-8,' +
    encodeURIComponent(
      `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" fill="white">${body}</svg>`,
    )
  )
}
const UTILITY_ICONS: Record<UtilityToolId, string> = {
  condenser: icon(
    54,
    55,
    '<rect width="54" height="55" rx="6" fill="#26a9e1"/><path d="M40 22a13 13 0 1 0 0 12l-7-3a6 6 0 1 1 0-6Z"/>',
  ),
  heater: icon(
    44,
    55,
    '<path fill="#e6312e" d="M0 0h44v55H0z"/><path d="M12 15h20v6H19v3h11v6H19v4h13v6H12Z"/>',
  ),
  dhw: icon(
    56,
    56,
    '<circle fill="#068aa6" cx="28" cy="28" r="28"/><path d="M9 17h8l3 13 4-13h8l4 13 3-13h8l-7 25h-8l-4-14-4 14h-8Z"/>',
  ),
  electric: icon(
    64,
    60,
    '<path fill="#fbaa19" d="M32 0l32 23-12 37H12L0 23Z"/><path d="M23 21h19v7H30v3h11v6H30v3h12v7H23Z"/>',
  ),
  gas: icon(
    65,
    56,
    '<path fill="#f67224" d="M32.5 0L65 56H0Z"/><path d="M45 32a13 13 0 1 0 0 13V35H32v6h6a6 6 0 1 1 0-7Z"/>',
  ),
  other: icon(66, 57, '<path fill="#757575" d="M16.5 0h33L66 28.5 49.5 57h-33L0 28.5Z"/>'),
}

export function isUtilityToolId(id: ToolId): id is UtilityToolId {
  return UTILITY_TOOL_IDS.includes(id as UtilityToolId)
}

export function isUtilityEntityType(type: EntityType): type is UtilityEntityType {
  return UTILITY_TOOL_IDS.includes(type as UtilityToolId)
}

export function getUtilityIconByToolId(id: UtilityToolId): string {
  return UTILITY_ICONS[id]
}

export function getUtilityIconByEntityType(type: UtilityEntityType): string {
  return UTILITY_ICONS[type]
}
