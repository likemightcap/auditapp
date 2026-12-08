import type { AttachmentSection } from '../domain/audit/model.ts'

export interface CompanyCamProjectLink {
  provider: 'companycam'
  externalProjectId: string
}

type PhotoSource =
  | { provider: 'local'; captureMethod: 'camera-picker' | 'file-picker'; storage: 'local-only' }
  | { provider: 'companycam'; externalProjectId: string; externalPhotoId: string; storage: 'external-reference' }

export interface PhotoAsset {
  id: string
  jobId: string
  source: PhotoSource
  filename: string
  mimeType: string
  addedAt: string
  capturedAt?: string
  thumbnailRef?: string
  imageRef?: string
}

export interface PhotoScope {
  jobId: string
  section: AttachmentSection
  subsectionId?: string
  recordId?: string
  checklistRequirementId?: string
}

export interface PhotoAssignment extends PhotoScope {
  id: string
  assetId: string
}

export interface LocalPhoto {
  asset: PhotoAsset
  assignment: PhotoAssignment
  image: Blob
}

export interface AuditPhotoRepository {
  listPhotos(scope: PhotoScope): Promise<LocalPhoto[]>
  importPhotos(scope: PhotoScope, files: readonly File[], method: 'camera-picker' | 'file-picker'): Promise<void>
  unassignPhoto(scope: PhotoScope, assignmentId: string): Promise<void>
}

// The primary property photo is a job-section assignment with this reserved subsection, kept out of the Photos gallery.
export const PROPERTY_PHOTO_SUBSECTION = 'property-photo'

export interface PropertyPhotoRepository {
  getPropertyPhotos(jobIds: readonly string[]): Promise<Map<string, LocalPhoto>>
  setPropertyPhoto(jobId: string, file: File, method: 'camera-picker' | 'file-picker'): Promise<void>
}

export const photoTypes = ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif'] as const
export const photoAccept = photoTypes.join(',')
export function validatePhotoFiles(files: readonly File[]): void {
  if (files.length > 20 || files.reduce((total, file) => total + file.size, 0) > 100 * 1024 * 1024) {
    throw new Error('Select at most 20 images and 100 MB at a time.')
  }
  for (const file of files) {
    if (!photoTypes.some(type => type === file.type) || file.size === 0) {
      throw new Error(`${file.name}: choose a non-empty JPEG, PNG, WebP, GIF, or AVIF image.`)
    }
    if (file.size > 20 * 1024 * 1024) throw new Error(`${file.name}: images must be 20 MB or smaller.`)
  }
}
