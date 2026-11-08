import type { Field } from '../../domain/audit/fields.ts'

export type InputCell = {
  state: Field<unknown>['state']
  input: string | string[]
  reason: string
  inputIssue?: 'incomplete_date'
}
export const observationStates = [
  ['unanswered', 'Not entered'], ['unknown', 'Unknown'],
  ['not_observed', 'Not observed'], ['not_applicable', 'Not applicable'],
] as const
export const hasObservation = (cell: InputCell) => !['answered', 'unanswered'].includes(cell.state)

export function enterText(cell: InputCell, input: string): InputCell {
  if (input.trim() === '' && hasObservation(cell)) return { ...cell, input }
  return { state: input.trim() === '' ? 'unanswered' : 'answered', input, reason: '' }
}

export function chooseObservation(cell: InputCell, state: string): InputCell {
  const option = observationStates.find(([code]) => code === state)
  if (!option) throw new Error('Unknown observation state.')
  return { state: option[0], input: '', reason: state === cell.state ? cell.reason : '' }
}

export function enterDate(cell: InputCell, value: string, badInput: boolean): InputCell {
  if (badInput) return { ...cell, input: '', inputIssue: 'incomplete_date' }
  const next = enterText(cell, value)
  delete next.inputIssue
  return next
}

export function presetCode(cell: InputCell, presets: readonly { code: string }[]): string | undefined {
  if (cell.state !== 'answered' || typeof cell.input !== 'string' || !isNumericInput(cell.input)) return undefined
  return presets.find(({ code }) => Number(code) === Number(cell.input))?.code
}

export function isNumericInput(input: string): boolean {
  return /^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(input.trim())
}

export function formatPhoneForDisplay(value: string): string {
  const match = value.trim().match(/^([+\d(). -]+?)(?:\s*(?:ext\.?|x|#)\s*(\d+))?$/i)
  if (!match) return value
  const digits = match[1].replace(/\D/g, '')
  if (digits.length !== 10 && !(digits.length === 11 && digits.startsWith('1'))) return value
  if (match[1].includes('+') && !(digits.length === 11 && digits.startsWith('1'))) return value
  const local = digits.slice(-10)
  return `${digits.length === 11 ? '+1 ' : ''}(${local.slice(0, 3)}) ${local.slice(3, 6)}-${local.slice(6)}${match[2] ? ` ext. ${match[2]}` : ''}`
}
