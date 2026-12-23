export const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '.', '0', 'back'] as const
export type KeypadKey = typeof keys[number]

/** Applies one key to the text already in a reading. Pressing a digit never reformats what was typed. */
export function applyKey(text: string, key: KeypadKey): string {
  if (key === 'back') return text.slice(0, -1)
  if (key === '.') return text.includes('.') ? text : text === '' || text === '-' ? `${text}0.` : `${text}.`
  const digits = text.replace('-', '')
  return digits === '0' ? `${text.startsWith('-') ? '-' : ''}${key}` : text + key
}
