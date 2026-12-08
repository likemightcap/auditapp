// Hand-off from the HVAC Zones subsection to Home Layout: which zone to open in zone mode.
export const ZONE_FOCUS_KEY = 'audit-app-zone-focus-v1'
export interface ZoneFocus { jobId: string; zoneId: string | null }

export function requestZoneFocus(jobId: string, zoneId: string | null) {
  sessionStorage.setItem(ZONE_FOCUS_KEY, JSON.stringify({ jobId, zoneId }))
}
export function takeZoneFocus(jobId: string): ZoneFocus | null {
  const raw = sessionStorage.getItem(ZONE_FOCUS_KEY)
  if (raw === null) return null
  sessionStorage.removeItem(ZONE_FOCUS_KEY)
  try {
    const value: unknown = JSON.parse(raw)
    if (!value || typeof value !== 'object' || !('jobId' in value) || value.jobId !== jobId) return null
    const zoneId = 'zoneId' in value && typeof value.zoneId === 'string' ? value.zoneId : null
    return { jobId, zoneId }
  } catch {
    return null
  }
}
