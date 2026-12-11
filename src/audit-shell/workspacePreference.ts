import { auditSections, type SectionId } from './routes.ts'

export const workspacePreferenceKey = (jobId: string) => `audit-app.audit-ui.workspace.v1.${encodeURIComponent(jobId)}`
export const workspaceSubsections = {
  job: ['customer', 'property', 'audit', 'bills', 'household', 'concerns'],
  building: ['general', 'configuration', 'foundation', 'systems'],
  envelope: ['attics', 'walls', 'openings', 'floors', 'foundations'],
  'hvac-dhw': ['zones', 'water'],
  testing: ['safety', 'blower', 'caz', 'duct', 'ventilation'],
} as const
export type SubsectionModule = keyof typeof workspaceSubsections
export interface WorkspacePreference {
  section: SectionId
  subsections: Partial<Record<SubsectionModule, string>>
}
export function readWorkspacePreference(storage: Pick<Storage, 'getItem'>, jobId: string): WorkspacePreference | null {
  const raw = storage.getItem(workspacePreferenceKey(jobId))
  if (raw === null) return null
  const value: unknown = JSON.parse(raw)
  if (!value || typeof value !== 'object' || !('section' in value) ||
      !auditSections.some(item => item.id === value.section) ||
      !('subsections' in value) || !value.subsections || typeof value.subsections !== 'object') {
    throw new Error('Invalid saved audit location.')
  }
  const subsections: WorkspacePreference['subsections'] = {}
  for (const module of Object.keys(workspaceSubsections) as SubsectionModule[]) {
    const subsection: unknown = Reflect.get(value.subsections, module)
    if (subsection === undefined || module === 'job' && (subsection === 'notes' || subsection === 'program')) continue
    // Heating, Cooling and Distribution were consolidated into Zones.
    if (module === 'hvac-dhw' && ['heating', 'cooling', 'distribution'].includes(String(subsection))) {
      subsections[module] = 'zones'
      continue
    }
    if (typeof subsection !== 'string' || !workspaceSubsections[module].some(id => id === subsection)) {
      throw new Error(`Invalid saved ${module} subsection.`)
    }
    subsections[module] = subsection
  }
  return { section: value.section as SectionId, subsections }
}
export function rememberWorkspace(storage: Pick<Storage, 'getItem' | 'setItem'>, jobId: string,
  section: SectionId, subsections: WorkspacePreference['subsections'] = {}) {
  const previous = readWorkspacePreference(storage, jobId)
  storage.setItem(workspacePreferenceKey(jobId), JSON.stringify({
    section, subsections: { ...previous?.subsections, ...subsections },
  }))
}
