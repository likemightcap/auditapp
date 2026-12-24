import { parseAuditJob, type AuditJob } from '../../domain/audit/model.ts'
import { AuditRepositoryError } from '../../repositories/AuditRepository.ts'
import { extractMapMeasurements } from '../../measurements/MapDataAdapter.ts'
import type { LayoutDocument } from '../../layout/layoutDocument.ts'
import { createMeasurementSettings, type AtticRepository, type MapMeasurements, type MeasurementSettings, type MeasurementSettingsInput } from '../../measurements/model.ts'

export interface AtticSnapshot {
  status: 'loading' | 'ready' | 'error'
  job: AuditJob | null
  settings: MeasurementSettings | null
  map: MapMeasurements | null
  layout: LayoutDocument | null
  draft: AuditJob | null
  preferences: MeasurementSettingsInput
  dirty: boolean
  saving: boolean
  saved: boolean
  error: unknown | null
  readError: unknown | null
  review: { job: AuditJob; settings: MeasurementSettings | null } | null
  inputs: Readonly<Record<string, string>>
  errors: Readonly<Record<string, string>>
}
// Everything edited through this session. Edits made while a save is running are kept for each of these.
const editedParts = ['envelope', 'testing', 'hvacZones', 'hvacSystems', 'distributionSystems', 'waterHeaters', 'improvements'] as const
const partNames: Record<typeof editedParts[number], string> = { envelope: 'Envelope', testing: 'Diagnostics', hvacZones: 'HVAC zones',
  hvacSystems: 'HVAC equipment', distributionSystems: 'Distribution', waterHeaters: 'Water heating', improvements: 'Replacement plans' }
const copyPart = <K extends typeof editedParts[number]>(target: AuditJob, source: AuditJob, key: K) => { target[key] = structuredClone(source[key]) }
type PendingText = { value: string; commit: (value: string) => void }

export class AtticSession {
  private snapshot: AtticSnapshot = {
    status: 'loading', job: null, settings: null, map: null, layout: null, draft: null, preferences: createMeasurementSettings(),
    dirty: false, saving: false, saved: false, error: null, readError: null, review: null, inputs: {}, errors: {},
  }
  private listeners = new Set<() => void>()
  private pending = new Map<string, PendingText>()
  private timer: ReturnType<typeof setTimeout> | null = null
  private running: Promise<void> | null = null
  private modalSaving: Promise<void> | null = null
  private epoch = 0
  private guards = new Map<string, string>()
  readonly id: string
  private repository: AtticRepository
  private onSaved: () => void
  constructor(id: string, repository: AtticRepository, onSaved: () => void) {
    this.id = id
    this.repository = repository
    this.onSaved = onSaved
  }
  getSnapshot = () => this.snapshot
  subscribe = (listener: () => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener) } }
  private publish(change: Partial<AtticSnapshot>) {
    this.snapshot = { ...this.snapshot, ...change }
    for (const listener of this.listeners) listener()
  }
  async load() {
    const request = ++this.epoch
    if (!this.snapshot.dirty) this.publish({ status: 'loading' })
    try {
      const context = await this.repository.getMeasurementContext(this.id)
      const map = context.layout ? extractMapMeasurements(context.layout) : null
      if (request !== this.epoch) return
      if (context.job.id !== this.id || map && map.source.jobId !== this.id) throw new Error('Attic data belongs to another job.')
      if (this.snapshot.dirty) {
        if (context.job.revision !== this.snapshot.job?.revision ||
            (context.settings?.revision ?? null) !== (this.snapshot.settings?.revision ?? null)) {
          this.publish({ error: new AuditRepositoryError('conflict', 'Audit or attic measurements changed elsewhere. Review before saving.'),
            review: { job: context.job, settings: context.settings }, map, layout: context.layout })
        } else this.publish({ map, layout: context.layout })
        return
      }
      this.publish({ status: 'ready', job: context.job, settings: context.settings, map, layout: context.layout,
        draft: context.job, preferences: context.settings ?? createMeasurementSettings(), error: null,
        readError: null, saved: false, review: null, inputs: {}, errors: {} })
    } catch (error) {
      if (request === this.epoch) this.publish({ status: this.snapshot.job ? 'ready' : 'error', readError: error })
    }
  }
  edit(mutator: (job: AuditJob, settings: MeasurementSettingsInput) => void) {
    const { draft, preferences } = this.snapshot
    if (!draft) throw new Error('Attic record has not loaded.')
    const next = structuredClone(draft)
    const nextSettings = structuredClone(preferences)
    mutator(next, nextSettings)
    this.publish({ draft: parseAuditJob(next), preferences: nextSettings, dirty: true, saved: false })
    this.queue()
  }
  text(id: string, value: string, commit: (value: string) => void) {
    this.pending.set(id, { value, commit })
    this.publish({ inputs: { ...this.snapshot.inputs, [id]: value }, dirty: true, saved: false })
  }
  commitText(id: string) {
    const pending = this.pending.get(id)
    if (!pending) return
    try {
      pending.commit(pending.value)
      this.pending.delete(id)
      const inputs = { ...this.snapshot.inputs }, errors = { ...this.snapshot.errors }
      delete inputs[id]; delete errors[id]
      this.publish({ inputs, errors })
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Invalid attic entry.'
      this.publish({ errors: { ...this.snapshot.errors, [id]: message } })
    }
  }
  // An inline entry that cannot be saved yet. Autosave continues for the rest; leaving the section waits for it.
  guard(id: string, message: string | null) {
    if (message === null) this.guards.delete(id)
    else this.guards.set(id, message)
  }
  private queue() {
    if (this.timer) clearTimeout(this.timer)
    if (!this.snapshot.error) this.timer = setTimeout(() => { void this.save() }, 400)
  }
  save = (): Promise<void> => {
    if (this.running) return this.running
    this.running = this.performSave().finally(() => { this.running = null })
    return this.running
  }
  private async performSave() {
    if (this.timer) clearTimeout(this.timer)
    if (this.pending.size || Object.keys(this.snapshot.errors).length || this.snapshot.error || !this.snapshot.dirty) return
    const { job, draft, settings, preferences } = this.snapshot
    if (!job || !draft) return
    const copy = parseAuditJob(draft)
    const changed = structuredClone(preferences)
    this.publish({ saving: true })
    try {
      const saved = await this.repository.saveAtticSnapshot(copy, settings?.revision ?? null, changed)
      const later = this.snapshot.draft !== draft || this.snapshot.preferences !== preferences || this.pending.size > 0
      const rebased = later && this.snapshot.draft
        ? structuredClone(saved.job) : saved.job
      if (later && this.snapshot.draft) for (const key of editedParts) copyPart(rebased, this.snapshot.draft, key)
      this.publish({ job: saved.job, settings: saved.settings, draft: rebased,
        preferences: later ? this.snapshot.preferences : saved.settings,
        dirty: later, saving: false, saved: !later, error: null })
      this.onSaved()
      if (later) this.queue()
    } catch (error) {
      this.publish({ saving: false, error })
    }
  }
  async flush() {
    if (this.modalSaving) await this.modalSaving
    for (const id of [...this.pending.keys()]) this.commitText(id)
    if (Object.keys(this.snapshot.errors).length) throw new Error('Correct the highlighted attic entries before leaving.')
    const [blocked] = this.guards.values()
    if (blocked) throw new Error(blocked)
    if (this.snapshot.error) throw this.snapshot.error
    while (this.snapshot.dirty || this.snapshot.saving) {
      await this.save()
      if (this.snapshot.error) throw this.snapshot.error
      if (Object.keys(this.snapshot.errors).length || this.pending.size) throw new Error('Attic entries need attention before leaving.')
    }
  }
  async saveModal(mutator: (job: AuditJob, settings: MeasurementSettingsInput) => void) {
    if (this.modalSaving) throw new Error('An attic change is already saving.')
    await this.flush()
    const operation = async () => {
      const { job, settings, preferences } = this.snapshot
      if (!job) throw new Error('The active attic job could not be loaded.')
      const next = structuredClone(job)
      const nextSettings = structuredClone(preferences)
      mutator(next, nextSettings)
      this.publish({ saving: true, saved: false })
      try {
        const saved = await this.repository.saveAtticSnapshot(parseAuditJob(next), settings?.revision ?? null, nextSettings)
        this.publish({ job: saved.job, settings: saved.settings, draft: saved.job,
          preferences: saved.settings, saving: false, saved: true, error: null })
        this.onSaved()
      } catch (error) {
        this.publish({ saving: false })
        throw error
      }
    }
    this.modalSaving = operation().finally(() => { this.modalSaving = null })
    return this.modalSaving
  }
  async retry() {
    if (this.snapshot.error instanceof AuditRepositoryError && this.snapshot.error.code === 'conflict') {
      await this.reviewLatest()
      return
    }
    this.publish({ error: null })
    await this.save()
  }
  async reviewLatest() {
    const context = await this.repository.getMeasurementContext(this.id)
    if (!context.job || context.job.id !== this.id) throw new Error('The active attic job could not be reviewed.')
    this.publish({ review: { job: context.job, settings: context.settings } })
  }
  applyReviewed() {
    const { review, job, draft, settings: baseSettings, preferences } = this.snapshot
    if (!review || !draft || !job) throw new Error('Review the latest attic record first.')
    const merged = structuredClone(review.job)
    for (const key of editedParts) {
      if (JSON.stringify(job[key]) === JSON.stringify(draft[key])) continue
      if (key !== 'envelope' && JSON.stringify(job[key]) !== JSON.stringify(review.job[key]))
        throw new Error(`${partNames[key]} also changed in another tab. This draft was retained; reconcile the two versions before saving.`)
      copyPart(merged, draft, key)
    }
    const latest = review.settings ?? createMeasurementSettings()
    const base = baseSettings ?? createMeasurementSettings()
    const settings = { ...latest,
      overrides: structuredClone(JSON.stringify(base.overrides) === JSON.stringify(preferences.overrides) ? latest.overrides : preferences.overrides),
      assemblyLinks: structuredClone(JSON.stringify(base.assemblyLinks) === JSON.stringify(preferences.assemblyLinks) ? latest.assemblyLinks : preferences.assemblyLinks),
      envelopeLinks: structuredClone(JSON.stringify(base.envelopeLinks) === JSON.stringify(preferences.envelopeLinks) ? latest.envelopeLinks : preferences.envelopeLinks) }
    this.publish({ job: review.job, settings: review.settings, draft: merged, preferences: settings,
      review: null, error: null, dirty: true })
    this.queue()
  }
  async discardReviewedDraft() {
    if (!this.snapshot.review || this.snapshot.saving || this.modalSaving) throw new Error('No conflicting draft can be discarded.')
    const reviewed = this.snapshot.review
    const context = await this.repository.getMeasurementContext(this.id)
    if (this.snapshot.review !== reviewed || this.snapshot.saving || this.modalSaving)
      throw new Error('The draft changed during recovery. Review the latest audit again.')
    if (context.job.id !== this.id) throw new Error('The latest record belongs to another job.')
    const map = context.layout ? extractMapMeasurements(context.layout) : null
    if (this.timer) clearTimeout(this.timer)
    ++this.epoch
    this.pending.clear()
    this.publish({ status: 'ready', job: context.job, draft: context.job, settings: context.settings,
      preferences: context.settings ?? createMeasurementSettings(), map, layout: context.layout,
      dirty: false, saved: false, error: null, readError: null, review: null, inputs: {}, errors: {} })
  }
  dispose() {
    ++this.epoch
    if (this.timer) clearTimeout(this.timer)
  }
}
