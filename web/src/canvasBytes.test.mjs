import assert from 'node:assert/strict'
import { test } from 'node:test'
import { canvasBytes } from './canvasBytes.ts'

const check = (design) => assert.equal(canvasBytes(design), new Blob([JSON.stringify(design)]).size)

test('incremental canvas byte count follows undo, edits, moves and non-ASCII strings', () => {
  const a = { id: 'a', type: 'text', text: '文字 🖋️ " \\ \n \ud800', hidden: undefined }
  const b = { id: 'b', type: 'rect', x: 12 }
  const home = { id: 'home', name: '主页', elements: [a, b] }
  const other = { id: 'detail', elements: [] }
  const before = { pages: [home, other], variables: [{ id: 'test', initial: true }] }
  check(before)
  for (const elements of [[a], [b, a], [{ ...a, text: '下一页' }, b], [], [a, { ...b, x: 200 }]]) {
    const page = { ...home, elements }
    check({ ...before, pages: [other, page] })
    check({ pages: [page], groups: [] })
    check({ pages: [page, { ...other, name: '👋' }], machines: [] })
    check(before)
  }
})

test('exact capacity boundary on a page with one edited layer', () => {
  const design = (text) => ({ pages: [{ elements: [{ text }] }] })
  const length = 6 * 1024 * 1024 - canvasBytes(design(''))
  for (const delta of [-1, 0, 1]) {
    assert.equal(canvasBytes(design('x'.repeat(length + delta))), 6 * 1024 * 1024 + delta)
  }
})
