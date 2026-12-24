import test from 'node:test'
import assert from 'node:assert/strict'
import { onPage, positioned, reorder, toolKeys } from './placement.ts'
import { makePage, insert, kinds, bound } from './protoData.ts'

const page = makePage('app')
test('pointer conversion uses the rendered sheet after zoom and scrolling', () => {
  assert.deepEqual(onPage(page, { left: 412.5, top: -51, width: 400, height: 865.625 }, { x: 568, y: 460 }), {
    x: 152,
    y: 498,
  })
  assert.deepEqual(onPage(page, { left: 200, top: 40, width: 195, height: 422 }, { x: 245, y: 115 }), {
    x: 90,
    y: 150,
  })
  assert.deepEqual(onPage(page, { left: 12, top: 10, width: 100, height: 200 }, { x: -20, y: 229 }), {
    x: 0,
    y: 844,
  })
})
test('text starts at the caret while icon placement uses the glyph center', () => {
  const at = { x: 64, y: 120 }
  const text = positioned(insert('text', page), page, at)
  const icon = positioned({ ...insert('icon', page), icon: 'Camera' }, page, at)
  assert.deepEqual([text.x, text.y + text.h / 2], [64, 120])
  assert.deepEqual([icon.x + icon.w / 2, icon.y + icon.h / 2, icon.icon], [64, 120, 'Camera'])
  assert.equal(page.elements.length, 0)
})
test('drawing in either direction yields identical bounds, except icons keep the preset size', () => {
  const rect = insert('rect', page)
  const a = { x: 279, y: 630 },
    b = { x: 55, y: 301 }
  const item = positioned(rect, page, a, b)
  assert.deepEqual(item, positioned(rect, page, b, a))
  assert.deepEqual([item.x, item.y, item.w, item.h], [55, 301, 224, 329])
  const icon = insert('icon', page)
  assert.deepEqual(positioned(icon, page, a, b), positioned(icon, page, a))
})
test('every tool stays in bounds near all edges and shortcuts are unique', () => {
  assert.equal(new Set(Object.values(toolKeys)).size, Object.keys(kinds).length)
  for (const type of Object.keys(kinds))
    for (const x of [0, 1, 386, 390])
      for (const y of [0, 1, 840, 844]) {
        const layer = positioned(insert(type, page), page, { x, y })
        assert.deepEqual(layer, bound(layer, page))
        assert.ok(toolKeys[type])
      }
})
test('reordering preserves the other layers and the original undo snapshot', () => {
  const p = { ...page, elements: [{ id: 'a' }, { id: 'b', link: 'c' }, { id: 'c' }] }
  assert.deepEqual(
    reorder(p, 'b', 'front').elements.map((x) => x.id),
    ['a', 'c', 'b'],
  )
  assert.deepEqual(
    reorder(p, 'b', 'back').elements.map((x) => x.id),
    ['b', 'a', 'c'],
  )
  assert.equal(reorder(p, 'unknown', 'back'), p)
  assert.deepEqual(
    p.elements.map((x) => x.id),
    ['a', 'b', 'c'],
  )
})
