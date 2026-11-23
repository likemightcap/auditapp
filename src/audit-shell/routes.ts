export const auditSections = [
  { id: 'job', title: 'Job', description: 'The people, property, and details behind the visit.' },
  { id: 'building', title: 'Building', description: 'The whole-home picture, from structure to occupancy.' },
  { id: 'envelope', title: 'Envelope', description: 'The surfaces and assemblies that separate inside from outside.' },
  { id: 'hvac-dhw', title: 'HVAC + DHW', description: 'Heating, cooling, distribution, and domestic hot water.' },
  { id: 'testing', title: 'Diagnostics & Safety', description: 'Document safety concerns, test conditions, and measured results.' },
  { id: 'layout', title: 'Layout', description: 'View the saved floorplans for this property.' },
  { id: 'review', title: 'Review Audit', description: 'Review findings, resolve outstanding observations, and confirm local completion.' },
] as const

export type SectionId = typeof auditSections[number]['id']
export type AuditRoute =
  | { page: 'recent' }
  | { page: 'new' }
  | { page: 'dashboard'; jobId: string }
  | { page: 'section'; jobId: string; section: SectionId }
  | { page: 'not-found' }

export function workspaceHref(jobId: string, section?: SectionId): string {
  return `#/jobs/${encodeURIComponent(jobId)}${section ? `/${section}` : ''}`
}

export function parseAuditRoute(hash: string): AuditRoute {
  if (hash === '' || hash === '#' || hash === '#/' || hash === '#/jobs') return { page: 'recent' }
  if (hash === '#/new') return { page: 'new' }
  const match = /^#\/jobs\/([^/]+)(?:\/([^/]+))?$/.exec(hash)
  if (!match) return { page: 'not-found' }
  let jobId: string
  try {
    jobId = decodeURIComponent(match[1])
  } catch (error) {
    if (!(error instanceof URIError)) throw error
    return { page: 'not-found' }
  }
  if (!jobId.trim() || Array.from(jobId).some((character) => {
    const code = character.charCodeAt(0)
    return code < 32 || code === 127
  })) return { page: 'not-found' }
  if (!match[2]) return { page: 'dashboard', jobId }
  const section = auditSections.find(({ id }) => id === match[2])
  return section ? { page: 'section', jobId, section: section.id } : { page: 'not-found' }
}

export function routeTitle(route: AuditRoute): string {
  switch (route.page) {
    case 'recent': return 'Recent Jobs'
    case 'new': return 'New Job'
    case 'dashboard': return 'Job Dashboard'
    case 'section': return auditSections.find(({ id }) => id === route.section)!.title
    case 'not-found': return 'Page not found'
  }
}
