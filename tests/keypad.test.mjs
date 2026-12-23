import test from 'node:test'
import assert from 'node:assert/strict'
import { applyKey } from '../src/audit-shell/diagnostics/keypadInput.ts'

const type = (start, ...keys) => keys.reduce(applyKey, start)

test('the number pad types exactly what is pressed and keeps signed and decimal readings valid', () => {
  assert.equal(type('', '2', '4', '5', '0'), '2450')
  assert.equal(type('0', '7'), '7')
  assert.equal(type('-', '5', '0'), '-50')
  assert.equal(type('', '.', '5', '.', '5'), '0.55')
  assert.equal(type('-0', '3'), '-3')
  assert.equal(type('24', 'back', 'back', 'back'), '')
})
