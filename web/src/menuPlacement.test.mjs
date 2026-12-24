import test from 'node:test'
import assert from 'node:assert/strict'
import { menuAxis } from './menuPlacement.ts'

test('canvas menus open adjacent to the pointer and flip at the far viewport edge', () => {
  assert.equal(menuAxis(38, 220, 0, 800), 41)
  assert.equal(menuAxis(789, 220, 0, 800), 566)
  assert.equal(menuAxis(0, 220, 0, 800), 8)
})

test('a menu on a pinched or short viewport stays within the visible bounds', () => {
  for (const point of [50, 150, 270, 400, 490]) {
    const pos = menuAxis(point, 210, 150, 300)
    assert.ok(pos >= 158 && pos + 210 <= 442)
  }
  assert.equal(menuAxis(180, 284, 150, 300), 158)
})
