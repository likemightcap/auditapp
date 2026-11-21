import { useEffect, useRef, useState } from 'react'
import type { AuditJob } from '../../domain/audit/model'
import type { AuditRepository } from '../../repositories/AuditRepository'
import { workspaceHref, parseAuditRoute } from '../routes'
import { buildNewJob, emptyNewJob, storageMessage, validateNewJob } from './jobDetails'
import type { NewJobErrors, NewJobValues } from './jobDetails'
import { Icon } from '../Icon'

const fields: readonly { key: keyof NewJobValues; label: string; autoComplete: string; required?: boolean; type?: 'date' }[] = [
  { key: 'customerName', label: 'Customer name', autoComplete: 'name', required: true },
  { key: 'auditDate', label: 'Audit date', autoComplete: 'off', type: 'date' },
  { key: 'addressLine1', label: 'Street address', autoComplete: 'address-line1', required: true },
  { key: 'addressLine2', label: 'Address line 2', autoComplete: 'address-line2' },
  { key: 'city', label: 'City', autoComplete: 'address-level2' },
  { key: 'state', label: 'State', autoComplete: 'address-level1' },
  { key: 'postalCode', label: 'ZIP / postal code', autoComplete: 'postal-code' },
]

export function NewJob({ repository, hidden, onCreated, onSaveState }: {
  repository: AuditRepository; hidden: boolean; onCreated: (job: AuditJob) => void
  onSaveState: (state: 'idle' | 'saving' | 'error' | 'saved') => void
}) {
  const [values, setValues] = useState<NewJobValues>({ ...emptyNewJob })
  const [errors, setErrors] = useState<NewJobErrors>({})
  const [failure, setFailure] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [validationAttempt, setValidationAttempt] = useState(0)
  const savingRef = useRef(false)
  const candidate = useRef<AuditJob | undefined>(undefined)
  const form = useRef<HTMLFormElement>(null)
  const failureNotice = useRef<HTMLDivElement>(null)
  const dirty = Object.values(values).some((value) => value.length > 0)

  useEffect(() => {
    if (!dirty && !saving) return
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = '' }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty, saving])

  useEffect(() => {
    if (hidden) return
    if (failure) failureNotice.current?.focus()
  }, [failure, hidden])

  useEffect(() => {
    if (validationAttempt) form.current?.querySelector<HTMLInputElement>('[aria-invalid="true"]')?.focus()
  }, [validationAttempt])

  const clear = () => {
    setValues({ ...emptyNewJob })
    setErrors({})
    setFailure(null)
    candidate.current = undefined
    onSaveState('idle')
  }

  const submit = async () => {
    if (savingRef.current) return
    const validation = validateNewJob(values)
    setErrors(validation)
    if (Object.keys(validation).length) {
      setValidationAttempt((value) => value + 1)
      return
    }
    savingRef.current = true
    setSaving(true)
    setFailure(null)
    onSaveState('saving')
    let saved: AuditJob | undefined
    try {
      candidate.current = buildNewJob(values, candidate.current)
      saved = await repository.create(candidate.current)
    } catch (error) {
      setFailure(storageMessage(error))
      onSaveState('error')
    } finally {
      savingRef.current = false
      setSaving(false)
    }
    if (saved) {
      clear()
      onCreated(saved)
      onSaveState('saved')
      if (parseAuditRoute(window.location.hash).page === 'new') window.location.hash = workspaceHref(saved.id)
    }
  }

  return <form className="audit-new-job" hidden={hidden} ref={form} noValidate onSubmit={(event) => {
    event.preventDefault()
    void submit()
  }}>
    <div className="audit-form-body audit-scroll-region" role="region" aria-label="New job details" tabIndex={0}>
      <p className="audit-form-intro">Start with the customer and property. Other fields are optional.
        Details are not saved until you choose Create Job.</p>
      {failure && <div className="audit-save-error" role="alert" tabIndex={-1} ref={failureNotice}>
        <strong>Job was not saved.</strong><p>{failure}</p><p>Your entries are still here. Retry with Create Job.</p>
      </div>}
      {[{ title: 'Customer and visit', icon: 'users' as const, fields: fields.slice(0, 2) },
        { title: 'Property address', icon: 'home' as const, fields: fields.slice(2) }].map(group =>
        <fieldset className="audit-new-group" key={group.title}><legend><Icon name={group.icon} />{group.title}</legend>
        <div className="audit-new-fields">
        {group.fields.map(({ key, label, autoComplete, required, type }) => <div className={`audit-field audit-field-${key}`} key={key}>
          <label htmlFor={`new-job-${key}`}>{label} <span>{required ? '(required)' : '(optional)'}</span></label>
          <input id={`new-job-${key}`} name={key} type={type ?? 'text'} autoComplete={autoComplete}
            value={values[key]} required={required} disabled={saving}
            aria-invalid={errors[key] ? true : undefined} aria-describedby={errors[key] ? `new-job-${key}-error` : undefined}
            onChange={(event) => {
              setValues((previous) => ({ ...previous, [key]: event.target.value }))
              setErrors((previous) => ({ ...previous, [key]: undefined }))
            }} />
          {errors[key] && <p id={`new-job-${key}-error`} className="audit-field-error">{errors[key]}</p>}
        </div>)}
        </div></fieldset>)}
    </div>
    <div className="audit-form-actions">
      <p role="status">{saving ? 'Saving locally...' : 'Local browser storage only'}</p>
      <button className="audit-button audit-button-secondary" type="button" disabled={saving} onClick={() => {
        if (dirty && !window.confirm('Discard these unsaved job details?')) return
        clear()
        window.location.hash = '#/'
      }}>Cancel</button>
      <button className="audit-button" type="submit" disabled={saving}>{saving ? 'Saving...' : 'Create Job'}</button>
    </div>
  </form>
}
