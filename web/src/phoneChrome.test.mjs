import test from 'node:test'
import assert from 'node:assert/strict'
import { createPlayback } from './behavior.ts'
import { createLogic } from './logic.ts'
import { phoneChrome } from './phoneChrome.ts'
import { makePage } from './protoData.ts'

const light = { clock: 'black', icons: 'black', gesture: 'black' }
const dark = { clock: 'white', icons: 'white', gesture: 'white' }
const bg = { type: 'rect', x: 0, y: 0, w: 390, h: 844, bg: '#101214' }
function chrome(...layers) {
  const page = makePage('app', 'phone')
  page.elements = layers.map((l, i) => ({ id: 'layer' + i, ...l }))
  const design = { pages: [page] }
  return phoneChrome(page, createPlayback(design), createLogic(design))
}

test('phone system controls use the prototype background independently of the workspace', () => {
  assert.deepEqual(chrome(), light)
  assert.deepEqual(chrome(bg), dark)
  assert.deepEqual(chrome({ ...bg, bg: '#f0eeee' }), light)
  assert.deepEqual(chrome({ ...bg, h: 56 }), { ...dark, gesture: 'black' })
  assert.deepEqual(chrome({ ...bg, y: 800, h: 44 }), { ...light, gesture: 'white' })
  assert.deepEqual(chrome({ ...bg, w: 160, h: 48 }), { ...light, clock: 'white' })
})

test('photos keep light icons until a visible header or footer covers them', () => {
  const photo = { ...bg, type: 'image', src: '/images/alps.webp' }
  assert.deepEqual(chrome(photo), dark)
  assert.deepEqual(chrome(photo, { ...bg, bg: '#FFFFFF', h: 60 }), { ...light, gesture: 'white' })
  assert.deepEqual(chrome({ ...photo, hidden: true }), light)
  assert.deepEqual(chrome({ ...photo, effect: { show: 'false' } }), light)
  assert.deepEqual(chrome({ ...bg, visibleWhen: { group: 'missing', condition: 'filled' } }), light)
})

test('transparent overlays composite in paint order and do not modify the design', () => {
  const original = structuredClone(bg)
  assert.deepEqual(chrome(bg, { ...bg, bg: '#FFFFFF00' }), dark)
  assert.deepEqual(chrome(bg, { ...bg, bg: '#FFFFFF99' }), light)
  assert.deepEqual(chrome({ ...bg, bg: '#000000AA' }), dark)
  assert.deepEqual(bg, original)
})
