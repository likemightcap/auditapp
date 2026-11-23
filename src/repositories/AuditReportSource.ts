import type { MeasurementContext } from '../measurements/model.ts'
import type { LocalPhoto } from './AuditPhotos.ts'

export interface AuditReportSource extends MeasurementContext {
  photos: LocalPhoto[]
}
