import { createAuditJob } from '../../src/domain/audit/model'
import { answered } from '../../src/domain/audit/fields'
import { IndexedDbAuditRepository } from '../../src/repositories/IndexedDbAuditRepository'

export const layoutTestJobs = ['phase5b-browser-a', 'phase5b-browser-b'] as const
function repository() {
  if (location.origin !== 'http://127.0.0.1:5193') throw new Error('Layout browser checks require the isolated test origin on port 5193.')
  return new IndexedDbAuditRepository()
}
export async function seedLayoutJobs() {
  const repo = repository()
  try {
    for (const [index, id] of layoutTestJobs.entries()) {
      const current = await repo.get(id)
      if (current) await repo.delete(id, current.revision)
      const job = createAuditJob()
      job.id = id
      job.customer.owners = [{ id: `${id}-owner`, name: answered(`Synthetic Layout Customer ${index + 1}`) }]
      job.property.addressLine1 = answered(`${100 + index} Integration Avenue`)
      job.property.city = answered('Trenton')
      job.property.state = answered('nj')
      await repo.create(job)
    }
    return layoutTestJobs
  } finally { repo.close() }
}
export async function readLayoutJob(id: string) {
  const repo = repository()
  try { return { job: await repo.get(id), layout: await repo.getLayout(id) } } finally { repo.close() }
}
export async function cleanupLayoutJobs() {
  const repo = repository()
  try {
    for (const id of layoutTestJobs) {
      const job = await repo.get(id)
      if (job) await repo.delete(id, job.revision)
    }
  } finally { repo.close() }
}
let restoreWrite: (() => void) | null = null
export function failLayoutWrites() {
  if (restoreWrite) throw new Error('Failure is already installed.')
  const original = IDBObjectStore.prototype.put
  IDBObjectStore.prototype.put = function (value, key) {
    if (this.name === 'layouts') throw new DOMException('Synthetic quota failure', 'QuotaExceededError')
    return key === undefined ? original.call(this, value) : original.call(this, value, key)
  }
  restoreWrite = () => { IDBObjectStore.prototype.put = original; restoreWrite = null }
}
export function restoreLayoutWrites() {
  if (!restoreWrite) throw new Error('No failure is installed.')
  restoreWrite()
}
