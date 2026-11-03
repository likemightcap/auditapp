import type { AuditJob } from '../../domain/audit/model.ts'
import { identifier } from '../../domain/audit/schema.ts'
import { AuditRepositoryError, type AuditRepository } from '../../repositories/AuditRepository.ts'
import type { ReadState } from '../jobs/useAuditRead.ts'
import { applyEdits, cellFrom, fieldById, type Cell, type Section } from './fields.ts'

export interface JobSnapshot {
  base: AuditJob | null
  read: ReadState<AuditJob | null>
  cells: Readonly<Record<string, Cell>>
  dirty: readonly string[]
  errors: Readonly<Record<string, string>>
  saving: boolean
  error: unknown | null
  review: AuditJob | null
  reviewing: boolean
  saved: boolean
  section: Section
}

export class JobSession {
  private snapshot: JobSnapshot = {
    base: null, read: { status: 'loading' }, cells: {}, dirty: [], errors: {},
    saving: false, error: null, review: null, reviewing: false, saved: false, section: 'customer',
  }
  private listeners = new Set<() => void>()
  private generations = new Map<string, number>()
  private ids = new Map<string, string>()
  private readEpoch = 0
  private activeField: string | null = null
  private timer: ReturnType<typeof setTimeout> | undefined
  private alive = true
  private running: Promise<void> | null = null
  readonly id: string
  private repository: AuditRepository
  private onSaved: () => void
  private onChanged: () => void
  constructor(id: string, repository: AuditRepository, onSaved: () => void, onChanged: () => void = () => {}) {
    this.id = id
    this.repository = repository
    this.onSaved = onSaved
    this.onChanged = onChanged
  }
  getSnapshot = () => this.snapshot
  subscribe = (listener: () => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener) } }
  private publish(change: Partial<JobSnapshot>) {
    this.snapshot = { ...this.snapshot, ...change }
    if (this.alive) {
      for (const listener of this.listeners) listener()
      this.onChanged()
    }
  }
  private entityId = (slot: string) => {
    let id = this.ids.get(slot)
    if (!id) { id = identifier.create(); this.ids.set(slot, id) }
    return id
  }
  async load() {
    const epoch = ++this.readEpoch
    this.publish({ read: { status: 'loading' } })
    try {
      const job = await this.repository.get(this.id)
      if (epoch !== this.readEpoch || !this.alive) return
      if (job && job.id !== this.id) throw new AuditRepositoryError('invalid_data', 'Loaded job identity does not match.')
      if (job && this.snapshot.base && job.revision !== this.snapshot.base.revision &&
        (this.snapshot.dirty.length || this.snapshot.saving)) {
        this.publish({ read: { status: 'ready', data: job }, error: new AuditRepositoryError('conflict', 'Job changed elsewhere.') })
      } else {
        const changed = job?.revision !== this.snapshot.base?.revision
        this.publish({
          read: { status: 'ready', data: job },
          ...(job ? { base: job, ...(changed && !this.snapshot.dirty.length ? { cells: {} } : {}) } : {}),
          ...(!job && !this.snapshot.dirty.length && !this.snapshot.saving ? { base: null, cells: {}, saved: false } : {}),
          ...(!job && this.snapshot.dirty.length ? { error: new AuditRepositoryError('not_found', 'Job was deleted.') } : {}),
        })
      }
    } catch (error) {
      if (epoch === this.readEpoch && this.alive) this.publish({ read: { status: 'error', error } })
    }
  }
  cell(id: string): Cell {
    if (!this.snapshot.base) throw new Error('Cannot edit an unloaded job.')
    return this.snapshot.cells[id] ?? cellFrom(fieldById(id).get(this.snapshot.base))
  }
  edit(id: string, cell: Cell) {
    fieldById(id)
    if (!this.snapshot.base) throw new Error('Cannot edit an unloaded job.')
    this.generations.set(id, (this.generations.get(id) ?? 0) + 1)
    const dirty = new Set(this.snapshot.dirty)
    dirty.add(id)
    this.publish({ cells: { ...this.snapshot.cells, [id]: cell }, dirty: [...dirty], saved: false })
  }
  focus(id: string) { this.activeField = id }
  blur(id: string) { if (this.activeField === id) this.activeField = null; this.queue() }
  leave() { this.activeField = null; this.queue() }
  selectSection(section: Section) { this.leave(); this.publish({ section }) }
  queue() {
    clearTimeout(this.timer)
    if (this.alive && !this.snapshot.error) this.timer = setTimeout(() => { void this.save() }, 350)
  }
  save = (): Promise<void> => {
    if (this.running) return this.running
    this.running = this.performSave().finally(() => { this.running = null })
    return this.running
  }
  private async performSave() {
    clearTimeout(this.timer)
    if (!this.snapshot.base || this.snapshot.error || !this.alive) return
    const keys = this.snapshot.dirty.filter((id) => id !== this.activeField)
    if (!keys.length) return
    const versions = new Map(keys.map((id) => [id, this.generations.get(id)]))
    const cells = Object.fromEntries(keys.map((id) => [id, this.cell(id)]))
    try {
      const { job, errors } = applyEdits(this.snapshot.base, cells, this.entityId)
      this.publish({ errors })
      if (Object.keys(errors).length) return
      this.publish({ saving: true })
      const committed = await this.repository.save(job)
      if (committed.id !== this.id) throw new AuditRepositoryError('invalid_data', 'Saved job identity does not match.')
      ++this.readEpoch
      const dirty = this.snapshot.dirty.filter((id) => !versions.has(id) || versions.get(id) !== this.generations.get(id))
      const acknowledged = { ...this.snapshot.cells }
      for (const id of keys) {
        if (versions.get(id) === this.generations.get(id)) {
          acknowledged[id] = { ...cellFrom(fieldById(id).get(committed)), input: this.snapshot.cells[id].input }
        }
      }
      this.publish({ base: committed, read: { status: 'ready', data: committed }, cells: acknowledged, dirty, saving: false, saved: dirty.length === 0, error: null })
      if (this.alive) this.onSaved()
      if (dirty.some((id) => id !== this.activeField)) this.queue()
    } catch (error) {
      this.publish({ error, saving: false })
    }
  }
  retry = () => { this.publish({ error: null, review: null }); this.activeField = null; return this.save() }
  async reviewLatest() {
    this.publish({ reviewing: true })
    try {
      const job = await this.repository.get(this.id)
      if (!job) throw new AuditRepositoryError('not_found', 'Job was deleted; edits remain in memory.')
      if (job.id !== this.id) throw new AuditRepositoryError('invalid_data', 'Loaded job identity does not match.')
      this.publish({ review: job, reviewing: false })
    } catch (error) { this.publish({ error, reviewing: false }) }
  }
  applyReviewed = () => {
    const latest = this.snapshot.review
    if (!latest) throw new Error('Review the latest job before applying edits.')
    const cells = Object.fromEntries(this.snapshot.dirty.map((id) => [id, this.cell(id)]))
    this.publish({ base: latest, read: { status: 'ready', data: latest }, cells, review: null, error: null })
    this.activeField = null
    return this.save()
  }
  resume() { this.alive = true }
  pause() { this.alive = false; ++this.readEpoch; clearTimeout(this.timer) }
}
