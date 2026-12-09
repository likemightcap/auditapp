import { useSyncExternalStore } from 'react'
import type { ZoneOverlay } from '../domain/hvac/zones'

// Zone outlines for the floor on screen. The zone layer publishes them; the map draws the lines at their own
// place in its stack (above rectangles, below windows, doors and labels) while the badges sit above everything.
let overlays: readonly ZoneOverlay[] = []
const listeners = new Set<() => void>()

export function publishZoneLines(next: readonly ZoneOverlay[]) {
  if (JSON.stringify(next) === JSON.stringify(overlays)) return
  overlays = next
  for (const listener of listeners) listener()
}
export function useZoneLines(): readonly ZoneOverlay[] {
  return useSyncExternalStore(listener => { listeners.add(listener); return () => { listeners.delete(listener) } }, () => overlays)
}
