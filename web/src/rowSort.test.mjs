import test from 'node:test'
import assert from 'node:assert/strict'
import { dropEdge, edgeScroll } from './rowSort.ts'

test('on row centres a drop crosses the target both up and down, including fractional scaling', () => {
  assert.equal(dropEdge(40, 20.5, 60.5, true), 'after')
  assert.equal(dropEdge(41, 20.5, 60.5, false), 'before')
  assert.equal(dropEdge(25, 20, 60, true), 'before')
  assert.equal(dropEdge(55, 20, 60, false), 'after')
})
test('scroll pressure is symmetric, bounded, and only active inside the viewport', () => {
  assert.equal(edgeScroll(0, 1, 121), 0)
  assert.equal(edgeScroll(122, 1, 121), 0)
  assert.equal(edgeScroll(1, 1, 121), -12)
  assert.equal(edgeScroll(121, 1, 121), 12)
  assert.equal(edgeScroll(26, 1, 121), -edgeScroll(96, 1, 121))
  assert.equal(edgeScroll(60, 1, 121), 0)
  assert.equal(edgeScroll(25, 16, 34), 0)
  assert.equal(edgeScroll(16, 16, 16), 0)
})
