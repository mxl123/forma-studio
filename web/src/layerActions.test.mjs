import test from 'node:test'
import assert from 'node:assert/strict'
import { shiftLayer } from './layerOrder.ts'
import { makePage } from './protoData.ts'
import { visible, createPlayback } from './behavior.ts'
import { conflictLabel, mergeCanvas } from './canvasMerge.ts'
import {
  arrange,
  bounds,
  duplicateLayers,
  enclosed,
  layerChange,
  layerRange,
  members,
  pickedIds,
  translate,
  units,
} from './layerActions.ts'

const rect = (id, x, y, w = 20, h = 20, fields = {}) => ({ id, x, y, w, h, type: 'rect', ...fields })
const a = rect('a', 20, 30)
const b = rect('b', 80, 90, 30, 40)
const c = rect('c', 220, 240, 50, 30)
const page = { ...makePage('app', 'p', '详情'), elements: [a, b, c] }
const all = ['a', 'b', 'c']
const ids = (page) => page.elements.map((l) => l.id)
const positions = (page) => page.elements.map((l) => [l.x, l.y])
const grouped = layerChange(page, ['a', 'b'], 'group')

test('marquee requires enclosure, ignores locked and hidden targets, and expands a selected group', () => {
  const box = { x: 20, y: 30, w: 90, h: 100 }
  assert.deepEqual(enclosed(page, box), ['a', 'b'])
  assert.deepEqual(enclosed(page, { ...box, w: 89 }), ['a'])
  assert.deepEqual(enclosed(grouped, { ...box, w: 89 }), ['a', 'b'])
  assert.deepEqual(
    enclosed(grouped, box, () => false),
    [],
  )
  assert.deepEqual(
    enclosed(grouped, box, (l) => l.id === 'a'),
    ['a', 'b'],
  )
  const blocked = layerChange(grouped, ['b'], 'lock')
  assert.deepEqual(enclosed(blocked, box), [])
  assert.deepEqual(enclosed(layerChange(page, ['b'], 'hide'), box), ['a'])
  assert.deepEqual(enclosed(layerChange(page, ['a'], 'lock'), box), ['b'])
})
test('toggle, single member, and filtered range are based on stable IDs', () => {
  assert.deepEqual(pickedIds(grouped, [], 'b', false), ['a', 'b'])
  assert.deepEqual(pickedIds(grouped, [], 'b', false, true), ['b'])
  assert.deepEqual(pickedIds(grouped, all, 'b', true), ['c'])
  assert.deepEqual(pickedIds(grouped, ['a'], 'b', true), ['a', 'b'])
  assert.deepEqual(layerRange(['c', 'a'], 'a', 'c'), ['c', 'a'])
  assert.deepEqual(layerRange(['c', 'a'], 'b', 'c'), ['c'])
})
test('moving selected layers clamps one delta and preserves internal layout at all edges', () => {
  const targets = members(page, ['a', 'c'])
  assert.deepEqual(positions(translate(page, targets, -150, -200)), [
    [0, 0],
    [80, 90],
    [200, 210],
  ])
  assert.deepEqual(positions(translate(page, targets, 1000, 2000)), [
    [140, 604],
    [80, 90],
    [340, 814],
  ])
  assert.equal(translate(page, targets, 0, 0), page)
  assert.deepEqual(positions(page), [
    [20, 30],
    [80, 90],
    [220, 240],
  ])
})
test('alignment uses the selected bounding box, including different widths and heights', () => {
  for (const [op, axis, coords] of [
    ['left', 'x', [20, 20, 20]],
    ['centerX', 'x', [135, 130, 120]],
    ['right', 'x', [250, 240, 220]],
    ['top', 'y', [30, 30, 30]],
    ['centerY', 'y', [140, 130, 135]],
    ['bottom', 'y', [250, 230, 240]],
    ['spaceX', 'x', [20, 115, 220]],
    ['spaceY', 'y', [30, 125, 240]],
  ]) {
    const result = arrange(page, page.elements, op)
    assert.deepEqual(
      result.elements.map((l) => l[axis]),
      coords,
      op,
    )
  }
  assert.equal(arrange(page, [a, b], 'spaceX'), page)
})
test('groups keep their visual order, align as a unit and can be dissolved from one member', () => {
  const next = layerChange(page, ['c', 'a'], 'group')
  assert.deepEqual(ids(next), ['b', 'a', 'c'])
  assert.equal(units(next.elements).length, 2)
  assert.deepEqual(bounds(next.elements), { x: 20, y: 30, w: 250, h: 240 })
  assert.deepEqual(positions(arrange(grouped, grouped.elements, 'right')), [
    [180, 30],
    [240, 90],
    [220, 240],
  ])
  const plain = layerChange(next, ['c'], 'ungroup')
  assert.ok(plain.elements.every((l) => !l.groupId))
  assert.deepEqual(ids(plain), ids(next))
  assert.ok(!a.groupId)
})
test('paint-order actions move past whole groups, even from a single member', () => {
  assert.deepEqual(ids(shiftLayer(grouped, 'c', -1)), ['c', 'a', 'b'])
  assert.deepEqual(ids(shiftLayer(grouped, 'a', 1)), ['c', 'a', 'b'])
  assert.equal(shiftLayer(grouped, 'b', -1), grouped)
  assert.deepEqual(ids(layerChange(grouped, ['a'], 'front')), ['c', 'a', 'b'])
  const locked = layerChange(grouped, ['b'], 'lock')
  assert.equal(shiftLayer(locked, 'a', 1), locked)
  assert.equal(layerChange(locked, ['a'], 'front'), locked)
  const single = duplicateLayers({ pages: [grouped] }, grouped, [grouped.elements[0]])
  assert.equal(single.page.elements.at(-1).groupId, undefined)
})
test('locked layers reject edits as a unit, visibility is independent of locking and playback', () => {
  const locked = layerChange(grouped, ['b'], 'lock')
  for (const op of ['delete', 'front', 'back', 'group', 'ungroup', { align: 'left' }, { name: 'test' }])
    assert.equal(layerChange(locked, all, op), locked)
  assert.equal(translate(locked, locked.elements, 4, 8), locked)
  const hidden = layerChange(locked, ['b'], 'hide')
  const state = createPlayback({ pages: [hidden] })
  assert.equal(visible(state, locked.elements[1]), true)
  assert.equal(visible(state, hidden.elements[1]), false)
  const shown = layerChange(hidden, ['b'], 'show')
  assert.deepEqual(shown, locked)
  assert.deepEqual(layerChange(shown, ['b'], 'unlock'), grouped)
})
test('duplicate offsets a group without colliding IDs, spilling off the artboard or reusing its group', () => {
  const copy = duplicateLayers({ pages: [grouped] }, grouped, grouped.elements.slice(0, 2), {
    x: 389,
    y: 843,
  })
  assert.equal(new Set(ids(copy.page)).size, 5)
  const [one, two] = members(copy.page, copy.ids)
  assert.equal(one.groupId, two.groupId)
  assert.notEqual(one.groupId, grouped.elements[0].groupId)
  assert.equal(two.x - one.x, b.x - a.x)
  assert.equal(two.y - one.y, b.y - a.y)
  assert.equal(two.x + two.w, page.width)
  assert.equal(two.y + two.h, page.height)
  assert.equal(duplicateLayers({ pages: [page] }, page, Array(298).fill(a)), undefined)
})
test('a layer name does not overwrite displayed text, stale renames cannot replace a newer one', () => {
  const model = { ...page, elements: [{ ...a, type: 'text', text: '去结算' }] }
  const named = layerChange(model, ['a'], { name: '  底部入口  ' })
  assert.equal(named.elements[0].name, '底部入口')
  assert.equal(named.elements[0].text, '去结算')
  assert.equal(layerChange(named, ['a'], { name: '旧标题' }), named)
  assert.deepEqual(layerChange(named, ['a'], { name: '', previous: '底部入口' }), model)
  assert.equal(layerChange(model, ['a'], { name: '甲'.repeat(81) }), model)
})
test('collaboration merges layer labels with independent ordering and reports conflicts with layer names', () => {
  const base = { pages: [page] }
  const mine = { pages: [layerChange(page, ['b'], { name: '卡片' })] }
  const team = { pages: [layerChange(page, ['b'], 'front')] }
  const result = mergeCanvas(base, mine, team)
  assert.deepEqual(result.conflicts, [])
  assert.deepEqual(ids(result.design.pages[0]), ['a', 'c', 'b'])
  assert.equal(result.design.pages[0].elements[2].name, '卡片')
  const clash = mergeCanvas(base, mine, { pages: [layerChange(page, ['b'], { name: '其他' })] })
  assert.equal(clash.conflicts.length, 1)
  assert.match(conflictLabel(clash.conflicts[0].path, base, mine, team), /图层名称/)
})
