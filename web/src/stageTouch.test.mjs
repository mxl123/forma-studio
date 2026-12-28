import assert from 'node:assert/strict'
import test from 'node:test'
import { pinchFrame, pinchScale, anchorDelta } from './stageTouch.ts'

const start = pinchFrame({ x: 50, y: 40 }, { x: 150, y: 40 })

test('a two-finger drag pans without zoom even if fingers swap order', () => {
  const next = pinchFrame({ x: 180, y: 25 }, { x: 80, y: 25 })
  assert.equal(pinchScale(0.72, start.span, next.span), 0.72)
  assert.deepEqual({ x: next.x - start.x, y: next.y - start.y }, { x: 30, y: -15 })
})

test('the point between fingers follows the midpoint across scale and layout changes', () => {
  const next = pinchFrame({ x: 30, y: 50 }, { x: 230, y: 50 })
  assert.equal(pinchScale(0.8, start.span, next.span), 1.6)
  const before = { left: 20, top: 10, width: 320, height: 500 }
  const after = { left: 8, top: -10, width: 640, height: 1000 }
  assert.deepEqual(anchorDelta(before, after, start, next), { x: 38, y: 0 })
})

test('limits respect fit, tiny board overviews and coincident fingers', () => {
  assert.equal(pinchScale(2, 20, 80), 3)
  assert.equal(pinchScale(0.4, 100, 0), 0.04)
  assert.equal(pinchScale(0.02, 100, 50), 0.02)
  assert.equal(pinchScale(1.2, 120, 10, 0.75), 0.75)
  assert.equal(pinchScale(0.7, 0, 40), 0.7)
})
