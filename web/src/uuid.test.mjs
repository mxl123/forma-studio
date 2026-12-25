import test from 'node:test'
import assert from 'node:assert/strict'
import { uuid } from './uuid.ts'

const pattern = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

test('uuid falls back to getRandomValues when randomUUID is unavailable', () => {
  assert.match(uuid(), pattern)
  const own = Object.prototype.hasOwnProperty.call(globalThis.crypto, 'randomUUID')
  const original = globalThis.crypto.randomUUID
  try {
    Object.defineProperty(globalThis.crypto, 'randomUUID', { value: undefined, configurable: true })
    const first = uuid()
    const second = uuid()
    assert.match(first, pattern)
    assert.match(second, pattern)
    assert.notEqual(first, second)
  } finally {
    if (own) Object.defineProperty(globalThis.crypto, 'randomUUID', { value: original, configurable: true })
    else delete globalThis.crypto.randomUUID
  }
})
