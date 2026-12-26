import { test } from 'node:test'
import assert from 'node:assert/strict'
import { canvasBytes } from './canvasBytes.ts'

const page = (id, elements) => ({ id, name: '页面', width: 390, height: 844, device: 'app', elements })
const layer = (id, text) => ({ id, type: 'text', x: 3, y: 24, w: 380, h: 32, text })
const check = (design) => assert.equal(canvasBytes(design), new Blob([JSON.stringify(design)]).size)

test('byte counts match the wire format for non-ASCII, escaped text, metadata and empty pages', () => {
  const first = layer('title', '研发审查 ✨\n\"\t\\💡\ud800')
  const pages = [page('overview', [first]), page('detail', [])]
  const base = { pages }
  check(base)
  const variable = { id: 'amount', name: '预算', initial: 19.8 }
  const changed = page('overview', [{ ...first, x: 9, name: undefined }, layer('amount', '¥21')])
  check({ pages: [changed, pages[1]], variables: [variable] })
  check({ pages: [pages[1], { ...changed, name: '🧩' }], groups: [], machines: [] })
  check({ pages: [{ ...changed, elements: changed.elements.slice(1) }] })
  check(base)
})

test('sizing handles independent edits, undo, moves and replacement of a rule', () => {
  const text = layer('label', '应用')
  const other = { ...layer('footer', '查看'), hidden: true }
  const first = page('edit', [text, other])
  const second = page('preview', [])
  check({ pages: [first] })
  const a = { ...first, elements: [{ ...text, effect: { show: 'true' } }, other] }
  check({ pages: [a, second] })
  check({
    pages: [
      { ...a, elements: [other] },
      { ...second, elements: [a.elements[0]] },
    ],
  })
  check({ pages: [first, second] })
})

test('the 6 MiB boundary is inclusive after a single-layer edit', () => {
  const limit = 6 * 1024 * 1024
  const pages = Array.from({ length: 5 }, (_, p) =>
    page(
      'p' + p,
      Array.from({ length: 300 }, (_, i) => layer('l' + i, '')),
    ),
  )
  const room = limit - new Blob([JSON.stringify({ pages })]).size
  const even = Math.floor(room / 1500)
  const filled = pages.map((p, index) => ({
    ...p,
    elements: p.elements.map((l, i) => ({
      ...l,
      text: 'x'.repeat(even + Number(index * 300 + i < room % 1500)),
    })),
  }))
  assert.equal(canvasBytes({ pages: filled }), limit)
  const adjust = (delta) => ({
    pages: filled.map((p, index) =>
      index !== 0
        ? p
        : {
            ...p,
            elements: p.elements.map((l, i) => (i ? l : { ...l, text: 'x'.repeat(l.text.length + delta) })),
          },
    ),
  })
  for (const delta of [-1, 1, 0]) {
    const design = adjust(delta)
    assert.equal(canvasBytes(design), limit + delta)
    check(design)
  }
})

test('a new collection is measured on edits to groups, variables and machines', () => {
  const pages = [page('edit', [layer('title', '提交')])]
  const before = {
    pages,
    groups: [{ id: 'catalog', name: '目录', min: 1, max: 3 }],
    variables: [{ id: 'count', name: '数量', initial: 0 }],
    machines: [{ id: 'flow', name: '步骤', states: ['编辑'], initial: '编辑', rules: [] }],
  }
  check(before)
  check({ ...before, variables: [{ ...before.variables[0], initial: 15000 }] })
  check({ ...before, groups: [], machines: undefined })
  check({ ...before, machines: [{ ...before.machines[0], states: ['编辑', '提交'] }] })
  check(before)
})

test('incremental counts remain exact across moves, replacement, undo, shared lists and UTF-8 boundary cases', () => {
  const empty = []
  let design = { pages: [page('p', empty)], variables: empty }
  const verify = (next) => {
    assert.equal(canvasBytes(next, design), new Blob([JSON.stringify(next)]).size)
    design = next
  }
  verify(design)
  const layers = Array.from({ length: 300 }, (_, i) => layer('l' + i, '草稿' + i))
  verify({ pages: [page('p', layers)] })
  const before = design
  for (let i = 0; i < 80; i++) {
    const elements = [...design.pages[0].elements]
    const k = (i * 13) % elements.length
    elements[k] = {
      ...elements[k],
      text: '字'.repeat(1250 + i * 5) + '💡\\t' + i,
      name: i % 3 ? '' : undefined,
    }
    if (i % 9 === 3) elements.reverse()
    if (i % 11 === 0) elements.pop()
    verify({ pages: [{ ...design.pages[0], elements, name: '编辑 ' + i }] })
  }
  verify(before)
  verify({ pages: [page('p', layers.slice().reverse()), page('q', empty)], groups: empty })
  verify({ pages: [design.pages[1], { ...design.pages[0], name: '另一个页面' }] })
})
