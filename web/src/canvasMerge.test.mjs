import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mergeCanvas, equalDesign, conflictLabel, conflictPreview } from './canvasMerge.ts'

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

function logicDesign() {
  const d = copy()
  d.variables = [{ id: 'qty', name: '数量', initial: 1 }]
  d.machines = [
    {
      id: 'order',
      name: '订单',
      initial: '草稿',
      states: ['草稿', '提交'],
      rules: [{ from: '草稿', event: '保存', to: '提交' }],
    },
  ]
  return d
}

test('independent first machine and variable additions survive with their dependent layers', () => {
  const a = logicDesign(),
    b = logicDesign()
  delete a.machines
  delete b.variables
  a.pages[0].elements[0].effect = { set: { qty: 'qty+1' } }
  b.pages[1].elements[0].effect = { machine: 'order', event: '保存' }
  const merged = mergeCanvas(base, a, b)
  assert.deepEqual(merged.conflicts, [])
  assert.deepEqual(merged.design, { ...logicDesign(), pages: [a.pages[0], b.pages[1]] })
})

test('metadata can merge with ordered rules and an independent layer style', () => {
  const o = logicDesign(),
    a = logicDesign(),
    b = logicDesign()
  a.machines[0].rules.push({ from: '提交', event: '重置', to: '草稿', set: { qty: '1' } })
  a.pages[0].elements[0].effect = { machine: 'order', event: '重置' }
  b.machines[0].name = '订单流程'
  b.pages[0].elements[0].x = 33
  const { conflicts, design } = mergeCanvas(o, a, b)
  assert.deepEqual(conflicts, [])
  assert.deepEqual(design.machines, [{ ...a.machines[0], name: '订单流程' }])
  assert.deepEqual(design.pages[0].elements[0], { ...a.pages[0].elements[0], x: 33 })
})

test('concurrent changes to anonymous rule arrays and effect configurations do not mix definitions', () => {
  const o = logicDesign(),
    a = logicDesign(),
    b = logicDesign()
  a.machines[0].rules.push({ from: '提交', event: '重置', to: '草稿' })
  b.machines[0].rules.push({ from: '提交', event: '修改', to: '草稿' })
  assertWholeChoice(o, a, b)
  const c = logicDesign(),
    d = logicDesign()
  c.pages[0].elements[0].effect = { machine: 'order', event: '保存' }
  d.pages[0].elements[0].effect = { request: { api: 'save' } }
  assertWholeChoice(o, c, d)
})

test('new rules, requests, guards and hidden expression branches cannot reference deleted or retyped variables', () => {
  const o = logicDesign()
  for (const edit of [
    (d) => (d.pages[0].elements[0].effect = { text: 'false ? qty : 0' }),
    (d) => (d.pages[0].elements[0].effect = { request: { api: 'run', params: { amount: 'qty*2' } } }),
    (d) => (d.machines[0].rules[0].guard = 'qty > 0'),
    (d) => (d.machines[0].rules[0].set = { qty: '5' }),
  ]) {
    const a = logicDesign(),
      b = logicDesign()
    edit(b)
    delete a.variables
    assertWholeChoice(o, a, b)
    a.variables = [{ id: 'qty', name: '数量', initial: '1' }]
    assertWholeChoice(o, a, b)
  }
  const a = logicDesign(),
    b = logicDesign()
  a.machines[0].rules = []
  b.pages[0].elements[0].effect = { machine: 'order', event: '保存' }
  assertWholeChoice(o, a, b)
})

test('a designer can add a transition while another editor configures the button action', () => {
  const o = logicDesign(),
    a = logicDesign(),
    b = logicDesign()
  const motion = { kind: 'fade', duration: 240 }
  a.pages[0].elements[0].effect = { transition: motion }
  b.pages[0].elements[0].effect = { machine: 'order', event: '保存' }
  const { design, conflicts } = mergeCanvas(o, a, b)
  assert.deepEqual(conflicts, [])
  assert.deepEqual(design.pages[0].elements[0].effect, {
    transition: motion,
    machine: 'order',
    event: '保存',
  })
})

test('whole canvas selection keeps ordered rule differences, conditions and assignment values', () => {
  const o = logicDesign(),
    a = logicDesign(),
    b = logicDesign()
  const first = { from: '草稿', event: '保存', to: '提交', guard: 'qty > 0', set: { qty: 'qty - 1' } }
  const fallback = { from: '草稿', event: '保存', to: '草稿' }
  a.machines[0].rules = [first, fallback]
  b.machines[0].rules = [fallback, first]
  const [full] = mergeCanvas(o, a, b).conflicts
  assert.equal(full.full, true)
  const [diff] = full.differences
  assert.equal(conflictLabel(diff.path, o), '状态机 · 订单（order） · 转换规则与顺序')
  assert.match(diff.mine, /第 1 条.*草稿 → 提交.*事件「保存」.*条件 qty > 0.*qty ← qty - 1/)
  assert.match(diff.team, /第 2 条.*草稿 → 提交/)
  assert.match(diff.team, /第 1 条.*无条件/)
  assert.doesNotMatch(diff.mine, /\[object Object\]/)
  assert.equal(mergeCanvas(o, a, b, { [full.path]: 'team' }).design, b)
})

test('variable conflicts distinguish initial type and identify their collection even on deletion', () => {
  const o = logicDesign(),
    a = logicDesign(),
    b = logicDesign()
  a.variables[0].initial = '2'
  b.variables[0].initial = 2
  const [diff] = mergeCanvas(o, a, b).conflicts[0].differences
  assert.equal(conflictLabel(diff.path, o), '变量 · 数量（qty） · 初始值')
  assert.equal(diff.mine, '文字「2」')
  assert.equal(diff.team, '数字 2')
  delete a.variables
  b.variables[0].name = '人数'
  const [removed] = mergeCanvas(o, a, b).conflicts[0].differences
  assert.equal(removed.mine, '已移除')
  assert.equal(removed.team, '人数 · 初始值 数字 2')
  assert.equal(conflictLabel(removed.path, o, a, b), '变量 · 数量（qty）')
  assert.equal(conflictLabel('/machines/顺序', o), '状态机顺序')
  assert.equal(conflictLabel('/variables/顺序', o), '变量顺序')
  assert.equal(conflictLabel('/machines/order/states', o), '状态机 · 订单（order） · 状态列表')
})

test('layer actions name the control, event, assignments, motion and connector mappings', () => {
  const o = logicDesign(),
    a = logicDesign(),
    b = logicDesign()
  a.pages[0].elements[0].effect = {
    set: { qty: 'qty+1' },
    machine: 'order',
    event: '保存',
    transition: { kind: 'left', duration: 220 },
  }
  b.pages[0].elements[0].effect = {
    request: { api: 'inventory', params: { amount: 'qty' }, map: { qty: 'items.0.count' } },
  }
  const [diff] = mergeCanvas(o, a, b).conflicts[0].differences
  assert.equal(conflictLabel(diff.path, o), 'list · 收藏（heading） · 交互逻辑')
  assert.match(diff.mine, /赋值 qty ← qty\+1/)
  assert.match(diff.mine, /状态机 订单（order） · 事件「保存」/)
  assert.match(diff.mine, /向左滑动 · 220 毫秒/)
  assert.match(diff.team, /请求 inventory/)
  assert.match(diff.team, /请求参数 amount ← qty/)
  assert.match(diff.team, /响应回填 qty ← items.0.count/)
  assert.doesNotMatch(diff.mine + diff.team, /保留内容|\[object Object\]/)
  assert.match(conflictLabel(diff.path + '/transition/duration', o), /转场动效 · 时长/)
})

test('late edits remain visible and full text is available without splitting emoji', () => {
  const a = copy(),
    b = copy()
  const prefix = '湖'.repeat(4900) + '🌳'.repeat(48)
  a.pages[0].elements[0].text = prefix + '我的'
  b.pages[0].elements[0].text = prefix + '团队'
  const [diff] = mergeCanvas(base, a, b).conflicts
  assert.equal(diff.mine, prefix + '我的')
  const clipped = conflictPreview(diff.mine, diff.team)
  assert.ok(clipped.isWellFormed())
  assert.ok(clipped.length < 210)
  assert.match(clipped, /我的$/)
  assert.match(conflictPreview(diff.team, diff.mine), /团队$/)
  assert.equal(conflictPreview('短文本', '另一段'), '短文本')
})

test('a whole design fallback explains an otherwise invisible dangling reference', () => {
  const o = logicDesign(),
    a = logicDesign(),
    b = logicDesign()
  delete a.variables
  b.pages[0].elements[0].effect = { enable: 'qty > 0' }
  const [full] = mergeCanvas(o, a, b).conflicts
  assert.equal(full.full, true)
  assert.match(full.reason, /list.*收藏.*qty/)
})
