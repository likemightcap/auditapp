import assert from 'node:assert/strict'
import test from 'node:test'
import { sidebarPreferenceKey, readSidebarPreference, writeSidebarPreference } from '../src/audit-shell/useSidebarPreference.ts'

test('sidebar preference reads only its own versioned UI key and keeps automatic defaults distinct', () => {
  for (const [stored, expected] of [[null, null], ['expanded', false], ['collapsed', true]]) {
    const keys = []
    assert.equal(readSidebarPreference({ getItem(key) { keys.push(key); return stored } }), expected)
    assert.deepEqual(keys, [sidebarPreferenceKey])
  }
  assert.equal(sidebarPreferenceKey, 'audit-app.audit-ui.sidebar.v1')
})

test('explicit sidebar choices write only the UI preference, never job or map storage', () => {
  const writes = []
  const storage = { setItem(key, value) { writes.push([key, value]) } }
  writeSidebarPreference(storage, true)
  writeSidebarPreference(storage, false)
  assert.deepEqual(writes, [[sidebarPreferenceKey, 'collapsed'], [sidebarPreferenceKey, 'expanded']])
})

test('invalid, blocked, and failed preference storage surface errors to the UI boundary', () => {
  assert.throws(() => readSidebarPreference({ getItem: () => '{"unapproved":"schema"}' }), /Unrecognized/)
  assert.throws(() => readSidebarPreference({ getItem() { throw new Error('Blocked') } }), /Blocked/)
  assert.throws(() => writeSidebarPreference({ setItem() { throw new Error('Quota') } }, true), /Quota/)
})
