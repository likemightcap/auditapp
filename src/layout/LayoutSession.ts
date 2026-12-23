import type { Project } from '../types'
import type { LayoutDocument, LayoutRepository } from './layoutDocument'
import type { EnvelopeTarget } from './navigation'

export interface LayoutSnapshot {
  status: 'new' | 'pending' | 'saving' | 'saved' | 'error'
  busy: boolean
  error: unknown | null
}

export class LayoutSession {
  readonly jobId: string
  readonly label: string
  private repository: LayoutRepository
  private document: LayoutDocument | null
  private current: Project
  private committed: Project
  private savedJson: string
  private committedJson: string
  private activities = new Map<string, () => boolean>()
  private snapshot: LayoutSnapshot
  private listeners = new Set<() => void>()
  private timer: ReturnType<typeof setTimeout> | undefined
  private running: Promise<void> | null = null
  private active = true
  private observed: Project | null = null
  // `target` opens a specific Envelope page or record instead of the page the auditor came from.
  onReturn: (target?: EnvelopeTarget) => void = () => { throw new Error('Return navigation is not connected.') }

  constructor(jobId: string, label: string, repository: LayoutRepository, document: LayoutDocument | null, initial: Project) {
    if (document && document.jobId !== jobId) throw new Error('Layout belongs to another job.')
    this.jobId = jobId
    this.label = label
    this.repository = repository
    this.document = document
    this.current = this.committed = initial
    this.savedJson = this.committedJson = JSON.stringify(initial)
    this.snapshot = { status: document ? 'saved' : 'new', busy: false, error: null }
  }
  getSnapshot = () => this.snapshot
  subscribe = (listener: () => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener) } }
  private publish(change: Partial<LayoutSnapshot>) {
    const next = { ...this.snapshot, ...change }
    if (next.status === this.snapshot.status && next.busy === this.snapshot.busy && next.error === this.snapshot.error) return
    this.snapshot = next
    for (const listener of this.listeners) listener()
  }
  registerActivity(key: string, read: () => boolean) {
    this.activities.set(key, read)
    return () => { this.activities.delete(key) }
  }
  isBusy = () => [...this.activities.values()].some((read) => read())
  hasUnsaved = () => this.isBusy() || this.committedJson !== this.savedJson || this.running !== null || this.snapshot.error !== null
  observe = (project: Project) => {
    this.current = project
    const busy = this.isBusy()
    if (this.observed === project && this.snapshot.busy === busy) return
    this.observed = project
    this.publish({ busy })
    if (busy) return
    const json = JSON.stringify(project)
    if (json === this.committedJson) return
    this.committed = project
    this.committedJson = json
    if (!this.snapshot.error) {
      this.publish({ status: json === this.savedJson ? this.document ? 'saved' : 'new' : 'pending' })
      clearTimeout(this.timer)
      this.timer = setTimeout(() => { void this.save() }, 350)
    }
  }
  private save(): Promise<void> {
    if (this.running) return this.running
    this.running = this.performSave().finally(() => { this.running = null })
    return this.running
  }
  private async performSave() {
    clearTimeout(this.timer)
    while (this.active && !this.snapshot.error && this.committedJson !== this.savedJson) {
      const project = this.committed
      const json = this.committedJson
      this.publish({ status: 'saving' })
      try {
        const document = await this.repository.saveLayout(this.jobId, this.document, project)
        if (document.jobId !== this.jobId) throw new Error('Saved layout identity does not match.')
        this.document = document
        this.savedJson = json
        this.publish({ status: this.committedJson === json ? 'saved' : 'pending' })
      } catch (error) {
        this.publish({ status: 'error', error })
      }
    }
  }
  async flush() {
    this.observe(this.current)
    if (this.isBusy()) throw new Error('Finish or cancel the current map edit before leaving.')
    if (this.snapshot.error) throw this.snapshot.error
    await this.save()
    if (this.snapshot.error) throw this.snapshot.error
    if (this.hasUnsaved()) throw new Error('The layout is still changing. Finish the edit and try again.')
  }
  async retry() {
    this.publish({ error: null, status: 'pending' })
    await this.save()
  }
  resume() { this.active = true; if (this.committedJson !== this.savedJson && !this.snapshot.error) this.timer = setTimeout(() => { void this.save() }, 350) }
  pause() { this.active = false; clearTimeout(this.timer) }
}
