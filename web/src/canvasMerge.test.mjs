import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mergeCanvas, equalDesign } from './canvasMerge.ts'

function page(id) {
  return {
    id,
    name: id,
    device: 'app',
    width: 390,
    height: 844,
    elements: [{ id: 'heading', type: 'text', text: '收藏', x: 24, y: 60, w: 200, h: 38 }],
  }
}
const base = { pages: [page('list'), page('confirm')] }
const copy = () => structuredClone(base)
test('merge independent edits on one layer and independent insertions by ID', () => {
  const a = copy(),
    b = copy()
  a.pages[0].elements[0].x = 28
  b.pages[0].elements[0].text = '我的收藏'
  a.pages[1].name = '页面二'
  b.pages.push(page('last'))
  a.pages.unshift(page('first'))
  const { design, conflicts } = mergeCanvas(base, a, b)
  assert.deepEqual(conflicts, [])
  assert.deepEqual(
    design.pages.map((p) => p.name),
    ['first', 'list', '页面二', 'last'],
  )
  assert.deepEqual(design.pages[1].elements[0], { ...b.pages[0].elements[0], x: 28 })
  assert.equal(base.pages[0].elements[0].x, 24)
})
test('conflicts include both field values and can be selected individually', () => {
  const a = copy(),
    b = copy()
  a.pages[0].name = '本地'
  b.pages[0].name = '在线'
  a.pages[1].elements[0].x = 45
  b.pages[1].elements[0].x = 60
  const { conflicts } = mergeCanvas(base, a, b)
  assert.deepEqual(conflicts[0], { path: '/pages/list/name', mine: '本地', team: '在线' })
  const { design } = mergeCanvas(base, a, b, { [conflicts[0].path]: 'team', [conflicts[1].path]: 'mine' })
  assert.equal(design.pages[0].name, '在线')
  assert.equal(design.pages[1].elements[0].x, 45)
})
test('editing a removed layer requires a choice, and a dangling jump cannot silently merge', () => {
  const a = copy(),
    b = copy()
  a.pages[0].elements.pop()
  b.pages[0].elements[0].text = '修改'
  assert.equal(mergeCanvas(base, a, b).conflicts.length, 1)
  assert.deepEqual(mergeCanvas(base, a, b, 'team').design, b)
  const c = copy(),
    d = copy()
  c.pages[1].elements[0].link = 'list'
  d.pages.shift()
  assert.equal(mergeCanvas(base, c, d).conflicts.length, 1)
  assert.deepEqual(mergeCanvas(base, c, d, 'team').design, d)
})
test('order disputes, resize against newly moved objects and key order are handled separately', () => {
  assert.equal(equalDesign({ x: 1, y: 2 }, { y: 2, x: 1 }), true)
  const o = copy()
  o.pages.push(page('last'))
  const a = structuredClone(o),
    b = structuredClone(o)
  a.pages.reverse()
  b.pages.push(b.pages.shift())
  assert.equal(mergeCanvas(o, a, b).conflicts.length, 1)
  assert.deepEqual(mergeCanvas(o, a, b, 'team').design, b)
  const c = copy(),
    d = copy()
  c.pages[0].width = 260
  d.pages[0].elements[0].x = 130
  assert.deepEqual(mergeCanvas(base, c, d, 'mine').design, c)
})

const group = { id: 'outdoors', name: '户外活动', min: 0, max: 3 }
const option = { group: group.id, kind: 'option' }
function grouped() {
  const design = copy()
  design.groups = [{ ...group }]
  design.pages[0].elements[0].behavior = { ...option }
  return design
}
function assertWholeChoice(o, a, b) {
  const { conflicts } = mergeCanvas(o, a, b)
  assert.equal(conflicts.length, 1)
  assert.equal(conflicts[0].full, true)
  assert.match(conflicts[0].path, /交互配置.*完整画布/)
  assert.equal(mergeCanvas(o, a, b, { [conflicts[0].path]: 'team' }).design, b)
  assert.equal(mergeCanvas(o, a, b, { [conflicts[0].path]: 'mine' }).design, a)
}

test('first independent groups in a legacy design merge by ID, including prototype keys', () => {
  const a = copy()
  const b = copy()
  a.groups = [{ ...group, id: '__proto__' }]
  b.groups = [{ ...group, id: 'constructor' }]
  a.pages[0].elements[0].behavior = { ...option, group: '__proto__' }
  b.pages[1].elements[0].behavior = { ...option, group: 'constructor' }
  const { design, conflicts } = mergeCanvas(base, a, b)
  assert.deepEqual(conflicts, [])
  assert.deepEqual(design.groups, [...a.groups, ...b.groups])
  assert.deepEqual(design.pages, [a.pages[0], b.pages[1]])
  assert.equal(base.groups, undefined)
})

test('removing the old last group merges with a new unrelated group and keeps its bindings', () => {
  const o = grouped()
  const a = copy()
  const b = grouped()
  b.groups.push({ ...group, id: 'food' })
  b.pages[1].elements[0].behavior = { ...option, group: 'food' }
  const { design, conflicts } = mergeCanvas(o, a, b)
  assert.deepEqual(conflicts, [])
  assert.deepEqual(design.groups, [b.groups[1]])
  assert.deepEqual(design.pages, [a.pages[0], b.pages[1]])
})

test('individual group fields can be merged with separate style, link and binding changes', () => {
  const o = grouped()
  const a = grouped()
  const b = grouped()
  a.groups[0].min = 1
  a.groups[0].max = 5
  a.pages[0].elements[0].bg = '#ffffff'
  b.groups[0].max = 4
  b.groups[0].requireChange = true
  b.pages[0].elements[0].behavior.initial = true
  b.pages[0].elements[0].link = 'confirm'
  const path = '/groups/outdoors/max'
  const { design, conflicts } = mergeCanvas(o, a, b, { [path]: 'team' })
  assert.deepEqual(conflicts, [{ path, mine: '5', team: '4' }])
  assert.deepEqual(design.groups, [{ ...group, min: 1, max: 4, requireChange: true }])
  assert.deepEqual(design.pages[0].elements[0], { ...b.pages[0].elements[0], bg: '#ffffff' })
})

test('competing edits to one behavior remain atomic and describe each side', () => {
  const o = grouped()
  const a = grouped()
  const b = grouped()
  a.pages[0].elements[0].behavior.kind = 'submit'
  b.pages[0].elements[0].behavior.initial = true
  const { conflicts } = mergeCanvas(o, a, b)
  assert.deepEqual(conflicts, [
    {
      path: '/pages/list/elements/heading/behavior',
      mine: '提交 · 户外活动',
      team: '选项 · 户外活动 · 默认选中',
    },
  ])
  assert.deepEqual(mergeCanvas(o, a, b, 'team').design, b)
  assert.deepEqual(mergeCanvas(o, a, b, 'mine').design, a)
})

test('group deletion cannot silently remove changed groups, leave dangling new bindings or mix new definitions', () => {
  const o = grouped()
  const a = copy()
  const b = grouped()
  b.groups[0].min = 1
  assertWholeChoice(o, a, b)
  assertWholeChoice(base, o, b)
  const c = grouped()
  c.pages[1].elements[0].behavior = { ...option, kind: 'count' }
  assertWholeChoice(o, a, c)
  assertWholeChoice(o, c, a)
})

test('visibility may refer to a missing option, but never to a deleted group', () => {
  const o = grouped()
  const a = grouped()
  const b = grouped()
  delete a.pages[0].elements[0].behavior
  b.pages[1].elements[0].visibleWhen = { group: group.id, condition: 'unselected', value: 'heading' }
  const result = mergeCanvas(o, a, b)
  assert.deepEqual(result.conflicts, [])
  assert.deepEqual(result.design.pages, [a.pages[0], b.pages[1]])
  delete a.groups
  assertWholeChoice(o, a, b)
  assertWholeChoice(o, b, a)
})

test('visibility merges independently from behavior and resolves competing conditions as a whole', () => {
  const o = grouped()
  o.pages[0].elements[0].visibleWhen = { group: group.id, condition: 'selected', value: 'heading' }
  const a = structuredClone(o)
  const b = structuredClone(o)
  a.pages[0].elements[0].visibleWhen = { group: group.id, condition: 'filled' }
  b.pages[0].elements[0].behavior.initial = true
  const result = mergeCanvas(o, a, b)
  assert.deepEqual(result.conflicts, [])
  assert.deepEqual(result.design.pages[0].elements[0].visibleWhen, a.pages[0].elements[0].visibleWhen)
  assert.deepEqual(result.design.pages[0].elements[0].behavior, b.pages[0].elements[0].behavior)
  b.pages[0].elements[0].visibleWhen.value = 'other'
  const path = '/pages/list/elements/heading/visibleWhen'
  const { design, conflicts } = mergeCanvas(o, a, b, { [path]: 'team' })
  assert.deepEqual(conflicts, [
    { path, mine: '户外活动 · 已选择至少一项', team: '户外活动 · 选中指定项 · other' },
  ])
  assert.deepEqual(design, b)
})

test('initial limits are evaluated across all pages, deduplicating values and default layer IDs', () => {
  const o = grouped()
  const a = grouped()
  const b = grouped()
  a.groups[0].max = 1
  a.pages[0].elements[0].behavior.initial = true
  b.pages[1].elements[0].behavior = { ...option, initial: true }
  assert.deepEqual(mergeCanvas(o, a, b).conflicts, [])
  b.pages[1].elements[0].behavior.value = 'heading'
  assert.deepEqual(mergeCanvas(o, a, b).conflicts, [])
  b.pages[1].elements[0].behavior.value = 'another'
  assertWholeChoice(o, a, b)
})

test('independent bounds and group additions must fit in the merged canvas', () => {
  const o = grouped()
  const a = grouped()
  const b = grouped()
  a.groups[0].min = 2
  b.groups[0].max = 1
  assertWholeChoice(o, a, b)
  a.groups = Array.from({ length: 64 }, (_, i) => ({ ...group, id: String(i) }))
  delete a.pages[0].elements[0].behavior
  assertWholeChoice(base, a, b)
})

test('a field decision that turns invalid allows a subsequent explicit full design selection', () => {
  const o = grouped()
  const a = grouped()
  const b = grouped()
  a.groups[0].max = 2
  a.groups[0].min = 2
  b.groups[0].max = 1
  b.pages[0].elements[0].text = '团队修改'
  const { conflicts } = mergeCanvas(o, a, b)
  const next = mergeCanvas(o, a, b, { [conflicts[0].path]: 'team' })
  assert.equal(next.conflicts[0].full, true)
  assert.equal(mergeCanvas(o, a, b, { [next.conflicts[0].path]: 'mine' }).design, a)
})
