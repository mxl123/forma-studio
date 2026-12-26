import { test } from 'node:test'
import assert from 'node:assert/strict'
import { transferDesign, transferLayers } from './boardTransfer.ts'

const a = {
  id: 'cta',
  type: 'button',
  x: 10,
  y: 22,
  w: 150,
  h: 42,
  groupId: 'action',
  link: 'next',
  behavior: { kind: 'option', group: 'ticket' },
  effect: { transition: 'fade' },
}
const b = { id: 'cta_2', type: 'text', x: 22, y: 32, w: 30, h: 18, groupId: 'action' }
const from = {
  id: 'home',
  width: 390,
  height: 844,
  elements: [{ ...a, id: 'hero', groupId: undefined }, a, b],
}
const to = { id: 'details', width: 320, height: 700, elements: [a] }
test('moving a selected group between boards preserves paint order, interactions, option keys, and a shared clamp', () => {
  const result = transferLayers(from, to, ['cta_2'], { x: 280, y: -40 })
  assert.deepEqual(result.ids, ['cta_3', 'cta_2'])
  assert.equal(result.to.elements[1].link, 'next')
  assert.equal(result.to.elements[1].effect, a.effect)
  assert.deepEqual(result.to.elements[1].behavior, { ...a.behavior, value: 'cta' })
  assert.deepEqual(
    result.to.elements.slice(1).map((l) => [l.x, l.y, l.groupId]),
    [
      [170, 0, 'action_2'],
      [182, 10, 'action_2'],
    ],
  )
  assert.deepEqual(result.box, { x: 170, y: 0, w: 150, h: 42 })
  assert.deepEqual(result.from.elements, [from.elements[0]])
  const next = { id: 'next' },
    design = { pages: [from, to, next], variables: [] }
  assert.deepEqual(transferDesign(design, result), { ...design, pages: [result.from, result.to, next] })
  assert.equal(from.elements.length, 3)
  assert.equal(to.elements.length, 1)
  assert.equal(a.behavior.value, undefined)
})
test('move never partially transfers a group or writes into a missing, locked, undersized or full target', () => {
  assert.match(transferLayers(from, from, ['cta']), /另一个/)
  assert.match(transferLayers(from, to, ['deleted']), /变化/)
  assert.match(transferLayers({ ...from, elements: [a, { ...b, locked: true }] }, to, ['cta']), /锁定/)
  assert.match(transferLayers(from, { ...to, width: 100 }, ['cta']), /放不下/)
  assert.match(transferLayers(from, { ...to, elements: Array(299).fill(a) }, ['cta']), /300/)
  const id = 'a'.repeat(64)
  const item = { ...a, id, behavior: { ...a.behavior, value: 'team' } }
  const result = transferLayers({ ...from, elements: [item] }, { ...to, elements: [item] }, [id])
  assert.match(result.ids[0], /^[a-z0-9_]{1,64}$/)
  assert.equal(result.to.elements[1].behavior.value, 'team')
})
