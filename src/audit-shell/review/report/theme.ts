import type { IconName } from './icons.ts'

export const ink = '#0f172a'
export const slate = '#334155'
export const muted = '#64748b'
export const faint = '#94a3b8'
export const line = '#e2e8f0'
export const canvas = '#f1f5f9'
export const navy = '#0b1b3a'

// One accent per report section, used for page headers, icons, charts and badges.
export const sections = {
  overview: { name: 'Overview', accent: '#2563eb', icon: 'review' },
  property: { name: 'Property & Household', accent: '#4f46e5', icon: 'household' },
  building: { name: 'Building', accent: '#0d9488', icon: 'building' },
  envelope: { name: 'Envelope', accent: '#16a34a', icon: 'envelope' },
  hvac: { name: 'HVAC & Hot Water', accent: '#ea580c', icon: 'hvac' },
  testing: { name: 'Testing & Safety', accent: '#e11d48', icon: 'testing' },
  utilities: { name: 'Utilities', accent: '#7c3aed', icon: 'bolt' },
  layout: { name: 'Home Layout', accent: '#0284c7', icon: 'layout' },
  photos: { name: 'Photo Gallery', accent: '#db2777', icon: 'camera' },
  notes: { name: 'Notes', accent: '#475569', icon: 'note' },
  appendix: { name: 'Technical Detail', accent: '#1e293b', icon: 'job' },
} as const satisfies Record<string, { name: string; accent: string; icon: IconName }>
export type SectionKey = keyof typeof sections

export const tones = {
  good: { bg: '#dcfce7', fg: '#166534' }, warn: { bg: '#fef3c7', fg: '#92400e' }, bad: { bg: '#ffe4e6', fg: '#9f1239' },
  info: { bg: '#dbeafe', fg: '#1e40af' }, neutral: { bg: '#f1f5f9', fg: '#475569' },
} as const
export type Tone = keyof typeof tones
