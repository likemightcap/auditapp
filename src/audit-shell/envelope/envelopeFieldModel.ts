import { useState } from 'react'
import { valueOf, type Field, type Measurement } from '../../domain/audit/fields'
import type { Option } from '../../domain/options/catalogs'

export function useEnvelopeFields() {
  const [inputs, setInputs] = useState<Record<string, string>>({})
  const [errors, setErrors] = useState<Record<string, string>>({})
  return { inputs, setInputs, errors, setErrors }
}
export type EnvelopeControls = ReturnType<typeof useEnvelopeFields>

export function fieldText(field: Field<string>, options?: readonly Option[]) {
  const value = valueOf(field)
  return value === undefined ? field.state.replace('_', ' ') :
    options?.find(item => item.code === value)?.label ?? value
}
export function fieldArea(field: Field<Measurement>) {
  const value = valueOf(field)
  return value && value.kind !== 'range' ? value.value : null
}
