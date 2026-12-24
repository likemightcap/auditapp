import { useEffect, useMemo, useRef, useState } from 'react'
import type { AuditJob } from '../domain/audit/model'
import type { MeasurementSettingsInput } from '../measurements/model'
import type { AtticSession, AtticSnapshot } from './envelope/AtticSession'

type Settings = MeasurementSettingsInput
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
const linksOf = (settings: Settings, id: string) => ({
  assemblyLinks: settings.assemblyLinks.filter(link => link.ceilingId === id),
  envelopeLinks: settings.envelopeLinks.filter(link => link.recordId === id),
})
function withLinks(settings: Settings, id: string, links: ReturnType<typeof linksOf>) {
  settings.assemblyLinks = [...settings.assemblyLinks.filter(link => link.ceilingId !== id), ...links.assemblyLinks]
  settings.envelopeLinks = [...settings.envelopeLinks.filter(link => link.recordId !== id), ...links.envelopeLinks]
}

/** Edits one record in place through the section's autosave. A new record joins the audit with its first real entry. */
export function useRecordEditor<T extends { id: string }>({ session, snapshot, list, initial, isNew, keepUntouched = false }: {
  session: AtticSession; snapshot: AtticSnapshot; list: (job: AuditJob) => T[]; initial: T; isNew: boolean
  // Choosing the category already says something (a basement exists), so Done keeps the record as it stands.
  keepUntouched?: boolean
}) {
  const { id } = initial
  const [draft, setDraft] = useState(() => structuredClone(initial))
  const stored = snapshot.draft ? list(snapshot.draft).find(item => item.id === id) : undefined
  const record = stored ?? draft
  const baseline = useRef<{ record: T; links: ReturnType<typeof linksOf> } | null>(null)
  baseline.current ??= { record: structuredClone(record), links: structuredClone(linksOf(snapshot.preferences ?? { assemblyLinks: [], envelopeLinks: [] } as unknown as Settings, id)) }
  const [invalid, setInvalid] = useState<Record<string, boolean>>({})
  const blocked = Object.values(invalid).some(Boolean)
  const check = useMemo(() => {
    const handlers = new Map<string, (bad: boolean) => void>()
    return (key: string) => {
      let handler = handlers.get(key)
      if (!handler) {
        handler = bad => setInvalid(previous => Boolean(previous[key]) === bad ? previous : { ...previous, [key]: bad })
        handlers.set(key, handler)
      }
      return handler
    }
  }, [])
  useEffect(() => {
    if (!blocked) return
    session.guard(id, 'Correct the highlighted entry before leaving. Everything else is saved.')
    return () => session.guard(id, null)
  }, [blocked, id, session])
  const modify = (mutate: (item: T, settings: Settings, job: AuditJob) => void) => {
    if (stored) {
      session.edit((job, settings) => {
        const item = list(job).find(entry => entry.id === id)
        if (!item) throw new Error('This record was removed. Review the latest audit.')
        mutate(item, settings, job)
      })
      return
    }
    const next = structuredClone(draft)
    const settings = structuredClone(snapshot.preferences)
    if (!snapshot.draft) return
    mutate(next, settings, structuredClone(snapshot.draft))
    setDraft(next)
    if (same(next, initial) && same(settings, snapshot.preferences)) return
    session.edit((job, saved) => {
      const existing = list(job).find(entry => entry.id === id)
      const item = existing ?? structuredClone(draft)
      mutate(item, saved, job)
      if (!existing) list(job).push(item)
    })
  }
  const remove = () => {
    if (stored) session.edit((job, settings) => {
      const items = list(job)
      const index = items.findIndex(item => item.id === id)
      if (index >= 0) items.splice(index, 1)
      withLinks(settings, id, { assemblyLinks: [], envelopeLinks: [] })
    })
    setInvalid({})
  }
  return {
    record, modify, check, blocked, stored: stored !== undefined, remove,
    changed: !same(record, baseline.current.record) || !same(linksOf(snapshot.preferences ?? { assemblyLinks: [], envelopeLinks: [] } as unknown as Settings, id), baseline.current.links),
    // Puts the record back as it was when it was opened.
    undo: () => {
      const before = baseline.current
      setInvalid({})
      if (!before || !stored) { setDraft(structuredClone(initial)); return }
      session.edit((job, settings) => {
        const items = list(job)
        const index = items.findIndex(item => item.id === id)
        if (index >= 0) items[index] = structuredClone(before.record)
        withLinks(settings, id, structuredClone(before.links))
      })
    },
    // Accepts the entries. Returns false when nothing was entered, so no blank record is left behind.
    finish: (): boolean => {
      const untouched = isNew && same(record, initial)
      if (untouched && !keepUntouched) { remove(); return false }
      if (!stored) session.edit(job => { list(job).push(structuredClone(record)) })
      baseline.current = { record: structuredClone(record), links: structuredClone(linksOf(snapshot.preferences, id)) }
      return true
    },
  }
}
export type RecordEditor<T extends { id: string }> = ReturnType<typeof useRecordEditor<T>>

/** Which card is open, and the new record being entered above the saved ones. */
export function useRecordCards<T extends { id: string }, C = undefined>(initialOpen: string | null = null) {
  const [openId, setOpenId] = useState<string | null>(initialOpen)
  const [fresh, setFresh] = useState<{ record: T; context: C } | null>(null)
  return {
    openId, fresh,
    open: (id: string | null) => { setOpenId(id); setFresh(previous => previous && previous.record.id !== id ? null : previous) },
    add: (record: T, context: C) => { setFresh({ record, context }); setOpenId(record.id) },
    close: () => { setOpenId(null); setFresh(null) },
  }
}
