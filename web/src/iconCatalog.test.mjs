import { test } from 'node:test'
import assert from 'node:assert/strict'
import { matchingIcons, iconNames, iconLabel, iconGesture } from './iconCatalog.ts'

test('the empty palette exposes the full set of uniquely labelled icons', () => {
  assert.deepEqual(matchingIcons('  '), iconNames)
  assert.equal(new Set(iconNames.map(iconLabel)).size, iconNames.length)
})
test('find icons by Chinese label, common alias or Lucide name', () => {
  assert.deepEqual(matchingIcons('爱心'), ['Heart'])
  assert.deepEqual(matchingIcons('  Map PIN  '), ['MapPin'])
  assert.deepEqual(matchingIcons('HOME'), ['House'])
  assert.deepEqual(matchingIcons('箭头 返回'), ['ChevronLeft', 'ArrowLeft'])
  assert.deepEqual(matchingIcons('不存在'), [])
})

test('icon gestures separate taps, drags and touch scrolling', () => {
  assert.equal(iconGesture(false, 1, -2, 100, true), 'pending')
  assert.equal(iconGesture(true, -3, 3, 200, true), 'pending')
  assert.equal(iconGesture(true, 0, 12, 80, true), 'scroll')
  assert.equal(iconGesture(true, 0, 12, 300, true), 'drag')
  assert.equal(iconGesture(true, 0, 12, 80, false), 'drag')
  assert.equal(iconGesture(true, -16, 12, 80, true), 'drag')
  assert.equal(iconGesture(false, 0, 12, 80, true), 'drag')
})
