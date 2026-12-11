import { useEffect, useRef, useState } from 'react'
import type { AuditJob } from '../../domain/audit/model'
import type { AuditRepository } from '../../repositories/AuditRepository'
import { workspaceHref, parseAuditRoute } from '../routes'
import { jobStages, jobTemplates } from '../../domain/options/catalogs'
import { buildNewJob, emptyNewJob, isNewJobDirty, storageMessage, validateNewJob } from './jobDetails'
import type { NewJobErrors, NewJobValues } from './jobDetails'
import { Icon } from '../Icon'

interface NewJobField {
  key: keyof NewJobValues; label: string; autoComplete: string; required?: boolean
  type?: 'date' | 'tel' | 'email'; options?: readonly { code: string; label: string }[]
}
const setupFields: readonly NewJobField[] = [
  { key: 'jobTemplate', label: 'Job template', autoComplete: 'off', required: true, options: jobTemplates },
  { key: 'jobStage', label: 'Job stage', autoComplete: 'off', required: true, options: jobStages },
]
const fields: readonly NewJobField[] = [
  { key: 'customerName', label: 'Primary customer name', autoComplete: 'name', required: true },
  { key: 'customerPhone', label: 'Primary customer phone', autoComplete: 'tel', type: 'tel' },
  { key: 'customerEmail', label: 'Primary customer email', autoComplete: 'email', type: 'email' },
  { key: 'auditDate', label: 'Audit date', autoComplete: 'off', type: 'date' },
  { key: 'auditor', label: 'Auditor', autoComplete: 'off' },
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
  const dirty = isNewJobDirty(values)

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
    if (validationAttempt) form.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus()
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
      <p className="audit-form-intro">Choose the template and stage, then enter the customer and property.
        Other fields are optional. Details are not saved until you choose Create Job.</p>
      {failure && <div className="audit-save-error" role="alert" tabIndex={-1} ref={failureNotice}>
        <strong>Job was not saved.</strong><p>{failure}</p><p>Your entries are still here. Retry with Create Job.</p>
      </div>}
      {[{ title: 'Job setup', icon: 'job' as const, fields: setupFields, setup: true },
        { title: 'Customer', icon: 'users' as const, fields: fields.slice(0, 3) },
        { title: 'Property address', icon: 'home' as const, fields: fields.slice(5) },
        { title: 'Audit visit', icon: 'job' as const, fields: fields.slice(3, 5) }].map(group =>
        <fieldset className={`audit-new-group${group.setup ? ' audit-new-group-setup' : ''}`} key={group.title}>
        <legend><Icon name={group.icon} />{group.title}</legend>
        <div className="audit-new-fields">
        {group.fields.map(({ key, label, autoComplete, required, type, options }) => {
          const change = (value: string) => {
            setValues((previous) => ({ ...previous, [key]: value }))
            setErrors((previous) => ({ ...previous, [key]: undefined }))
          }
          const shared = {
            id: `new-job-${key}`, name: key, value: values[key], required, disabled: saving,
            'aria-invalid': errors[key] ? true as const : undefined,
            'aria-describedby': errors[key] ? `new-job-${key}-error` : undefined,
          }
          return <div className={`audit-field audit-field-${key}`} key={key}>
            <label htmlFor={`new-job-${key}`}>{label} <span>{required ? '(required)' : '(optional)'}</span></label>
            {options
              ? <select {...shared} onChange={(event) => change(event.target.value)}>
                {options.map(option => <option key={option.code} value={option.code}>{option.label}</option>)}
              </select>
              : <input {...shared} type={type ?? 'text'} autoComplete={autoComplete} onChange={(event) => change(event.target.value)} />}
            {errors[key] && <p id={`new-job-${key}-error`} className="audit-field-error">{errors[key]}</p>}
          </div>
        })}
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
