import test from 'node:test'
import assert from 'node:assert/strict'
import { accessSync } from 'node:fs'
import { bound, defaults, devices, insert, kinds, makePage, makePrototype } from './protoData.ts'

const id = /^[a-zA-Z0-9_-]{1,64}$/
const color = /^#[\da-f]{6}([\da-f]{2})?$/i

for (const device of Object.keys(devices)) {
  test(device + ' template survives JSON delivery and stays in bounds', () => {
    const design = JSON.parse(JSON.stringify(makePrototype(device)))
    assert.ok(design.pages.length > 1 && design.pages.length <= 50)
    const pages = new Set(design.pages.map((page) => page.id))
    assert.equal(pages.size, design.pages.length)
    for (const page of design.pages) {
      assert.match(page.id, id)
      assert.equal(page.device, device)
      assert.deepEqual([page.width, page.height], devices[device].slice(1))
      assert.ok(page.elements.length <= 300)
      assert.equal(new Set(page.elements.map((layer) => layer.id)).size, page.elements.length)
      for (const layer of page.elements) {
        assert.match(layer.id, id)
        assert.ok(Object.hasOwn(kinds, layer.type))
        assert.deepEqual(bound(layer, page), layer)
        if (layer.link) assert.ok(pages.has(layer.link), 'dangling link ' + layer.link)
        if (layer.bg) assert.match(layer.bg, color)
        if (layer.color) assert.match(layer.color, color)
        if (layer.type === 'image') {
          assert.match(layer.src, /^\/images\/[a-z]+\.webp$/)
          accessSync(new URL('../public' + layer.src, import.meta.url))
        }
      }
    }
  })

  test(device + ' preview can reach every page and return home', () => {
    const { pages } = makePrototype(device)
    const byId = new Map(pages.map((page) => [page.id, page]))
    for (const start of pages) {
      const visited = new Set()
      const pending = [start.id]
      while (pending.length) {
        const current = pending.pop()
        if (visited.has(current)) continue
        visited.add(current)
        for (const layer of byId.get(current).elements) {
          if (layer.link) pending.push(layer.link)
        }
      }
      assert.equal(visited.size, pages.length)
    }
  })
}

test('new pages and inserted layers have independent identifiers and fit the smallest artboard', () => {
  const page = { ...makePage('app'), width: 240, height: 240 }
  const ids = new Set()
  for (const type of Object.keys(kinds)) {
    for (let i = 0; i < 2; i++) {
      const layer = insert(type, page)
      assert.equal(layer.type, type)
      assert.match(layer.id, id)
      assert.ok(!ids.has(layer.id))
      ids.add(layer.id)
      assert.ok(Object.hasOwn(defaults, layer.type))
      assert.deepEqual(bound(layer, page), layer)
    }
  }
  assert.equal(page.elements.length, 0)
  assert.notEqual(makePage('app').id, page.id)
})

test('moving and resizing a layer never corrupts the prior version', () => {
  const page = makePage('app')
  const layer = Object.freeze({ id: 'logo', type: 'icon', x: -33, y: 808, w: 399, h: 79 })
  assert.deepEqual(bound(layer, page), { ...layer, x: 0, y: 765, w: 390 })
  assert.deepEqual(bound({ ...layer, x: 500, y: 900, w: 0, h: -10 }, page), {
    ...layer,
    x: 389,
    y: 843,
    w: 1,
    h: 1,
  })
  assert.deepEqual(bound({ ...layer, x: 14.1, y: 10.8, w: 21.7 }, page), { ...layer, x: 14, y: 11, w: 22 })
})

test('independent app templates preserve the document and pin anchors', () => {
  const first = makePrototype('app')
  first.pages[0].elements[0].text = 'changed locally'
  const second = makePrototype('app')
  assert.deepEqual(
    second.pages.map((page) => page.id),
    ['explore', 'detail', 'favorites'],
  )
  assert.notEqual(second.pages[0].elements[0].text, 'changed locally')
})
