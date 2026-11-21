import { useState, type ReactNode } from 'react'
import type { AuditJob } from '../../domain/audit/model'
import { AuditRepositoryError } from '../../repositories/AuditRepository'
import type { AtticSession } from '../envelope/AtticSession'
import { RecordEditor } from './DiagnosticEditor'

type RecordWithId = { id: string }
export function DiagnosticRecords<T extends RecordWithId>({ title, singular, session, entries, create, summary, fields, update, validate, validateDelete }: {
  title: string; singular: string; session: AtticSession; entries: readonly T[]; create: () => T;
  summary: (record: T, index: number) => ReactNode;
  fields: (record: T, set: <K extends keyof T>(key: K, value: T[K]) => void) => ReactNode;
  update: (job: AuditJob) => T[]; validate?: (record: T, job: AuditJob) => void
  validateDelete?: (record: T, job: AuditJob) => void
}) {
  const [editor, setEditor] = useState<{ record: T; existing: boolean } | null>(null)
  const save = (record: T, remove = false) => session.saveModal(job => {
    const list = update(job)
    const index = list.findIndex(item => item.id === record.id)
    if (editor?.existing && index < 0) throw new Error('This record no longer exists.')
    if (editor?.existing && JSON.stringify(list[index]) !== JSON.stringify(editor.record))
      throw new Error('A newer version of this record exists. Your modal draft has not overwritten it.')
    if (remove) {
      validateDelete?.(record, job)
      list.splice(index, 1)
    }
    else {
      validate?.(record, job)
      if (index < 0) list.push(record)
      else list[index] = record
    }
  }).catch(async (error: unknown) => {
    if (error instanceof AuditRepositoryError && error.code === 'conflict') await session.load()
    throw error
  })
  return <section className="audit-diagnostic-card audit-diagnostic-list">
    <header><h3>{title}</h3><button type="button" className="audit-button" onClick={() =>
      setEditor({ record: create(), existing: false })}>Add {singular}</button></header>
    {!entries.length && <p>No records entered.</p>}
    {entries.map((record, index) => <button type="button" key={record.id}
      className="audit-diagnostic-record" onClick={() => setEditor({ record, existing: true })}>{summary(record, index)}</button>)}
    {editor && <RecordEditor key={editor.record.id} initial={editor.record} title={`${editor.existing ? 'Edit' : 'Add'} ${singular}`}
      close={() => setEditor(null)} save={save} remove={editor.existing ? () => save(editor.record, true) : undefined} fields={fields} />}
  </section>
}
