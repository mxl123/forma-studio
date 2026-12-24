import test from 'node:test'
import assert from 'node:assert/strict'
import {
  createLogic,
  display,
  input,
  inputValue,
  invalidInput,
  settle,
  step,
  validateLogic,
} from './logic.ts'

const variable = (id, initial) => ({ id, name: id, initial })
const variables = [
  variable('qty', 1),
  variable('price', 3),
  variable('query', ''),
  variable('error', ''),
  variable('answer', ''),
  variable('total', 0),
  variable('ok', false),
]
const machine = {
  id: 'search',
  name: '查询',
  initial: '待查',
  states: ['待查', '加载中', '完成', '失败'],
  rules: [
    { from: '待查', event: '查询', to: '失败', guard: 'qty <= 0' },
    {
      from: '待查',
      event: '查询',
      to: '加载中',
      guard: 'qty >= 2',
      set: { price: 'price + qty', ok: 'false' },
    },
    { from: '待查', event: '查询', to: '待查', guard: 'qty > 0' },
    { from: '加载中', event: '收到', to: '完成', guard: 'total > 0 && len(answer) > 0', set: { ok: 'true' } },
    { from: '加载中', event: '出错', to: '失败', guard: "error != ''", set: { ok: 'false' } },
    { from: '失败', event: '查询', to: '加载中' },
    { from: '完成', event: '查询', to: '加载中', set: { ok: 'false' } },
    { from: '待查', event: '增加', to: '待查', set: { qty: 'qty+1' } },
  ],
}
const button = (effect) => ({ id: 'action', type: 'button', link: 'results', effect })
const request = {
  api: 'sample-search',
  params: { q: 'trim(query)', n: 'qty', amount: 'price * qty', stage: 'search' },
  map: { answer: 'items.0.title', total: 'meta.count' },
  error: 'error',
  success: '收到',
  failure: '出错',
}
const submit = button({
  enable: 'len(trim(query)) >= 2',
  set: { qty: 'qty+1' },
  machine: 'search',
  event: '查询',
  request,
})
const query = { id: 'q', type: 'input', effect: { bind: 'query' } }
const qty = { id: 'number', type: 'input', effect: { bind: 'qty' } }
const result = {
  id: 'result',
  type: 'text',
  effect: { show: "search == '完成' && ok", text: "answer + ' · ' + total" },
}
const design = {
  variables,
  machines: [machine],
  pages: [
    { id: 'form', elements: [query, qty, submit] },
    { id: 'results', elements: [result] },
  ],
}
const initial = () => createLogic(design)
const ready = () => input(initial(), query, '  山湖  ')
const response = { items: [{ title: '推荐文章' }], meta: { count: 2 } }

test('controlled text and number inputs use per-session state and keep intermediate typing out of calculations', () => {
  const start = initial()
  assert.equal(inputValue(start, qty), '1')
  assert.equal(display(start, submit).enabled, false)
  assert.equal(step(start, submit).allowed, false)
  assert.equal(display(ready(), submit).enabled, true)
  assert.equal(inputValue(start, query), '')
  const amount = { effect: { text: "'合计 ' + round(price * qty, 2)" } }
  assert.equal(display(start, amount).text, '合计 3')
  for (const draft of ['', '-', '.', '-.', '0x10', 'Infinity', '1e2', '9007199254740992']) {
    const typed = input(ready(), qty, draft)
    assert.equal(inputValue(typed, qty), draft)
    assert.equal(invalidInput(typed, qty), true)
    assert.equal(typed.values.has('qty'), false)
    assert.equal(display(typed, amount).text, '—')
    assert.equal(step(typed, submit).allowed, false)
    assert.equal(input(typed, qty, '-.5').values.get('qty'), -0.5)
  }
  const partial = input(start, qty, '02.')
  assert.equal(inputValue(partial, qty), '02.')
  assert.equal(partial.values.get('qty'), 2)
  const changed = step(partial, button({ set: { qty: '5' } })).logic
  assert.equal(inputValue(changed, qty), '5')
  assert.equal(inputValue(partial, qty), '02.')
  assert.equal(input(start, { ...qty, effect: { bind: 'qty', enable: 'false' } }, '3'), start)
})

test('incomplete numbers do not block unrelated lazy branches or lock the input while clearing it', () => {
  const field = { ...qty, effect: { bind: 'qty', enable: 'qty > 0' } }
  const empty = input(ready(), field, '')
  assert.equal(display(empty, field).enabled, true)
  assert.equal(display(empty, { effect: { show: 'true || qty > 0', text: 'ok ? qty : 0' } }).text, '0')
  assert.match(step(empty, submit).message, /有效数字/)
  assert.equal(input(empty, field, '23').values.get('qty'), 23)
})

test('assignments are simultaneous, sequential stages observe updated snapshots, failed steps roll back entirely', () => {
  const start = ready()
  const swap = step(start, button({ set: { qty: 'price', price: 'qty' } }))
  assert.equal(swap.logic.values.get('qty'), 3)
  assert.equal(swap.logic.values.get('price'), 1)
  assert.equal(start.values.get('qty'), 1)
  for (const bad of [
    { set: { qty: '123', price: '1/0' } },
    { set: { qty: '123', price: '"12"' } },
    { set: { qty: '123', search: '"加载中"' } },
    { ...submit.effect, request: { ...request, params: { q: 'query', amount: '1/0' } } },
    { set: { qty: '123' }, machine: 'search', event: '收到' },
    { show: 'false', set: { qty: '0' } },
    { enable: 'false', set: { qty: '0' } },
  ]) {
    const result = step(start, button(bad))
    assert.equal(result.allowed, false)
    assert.equal(result.logic, start)
    assert.equal(result.params, undefined)
  }
  const pending = step(start, submit)
  assert.equal(pending.allowed, true)
  assert.equal(pending.logic.states.get('search'), '加载中')
  assert.deepEqual(pending.params, { q: '山湖', n: 2, amount: 10, stage: '加载中' })
  const success = settle(pending.logic, submit, response)
  assert.equal(success.allowed, true)
  assert.equal(success.logic.states.get('search'), '完成')
  assert.deepEqual(display(success.logic, result), {
    show: true,
    enabled: true,
    interactive: false,
    text: '推荐文章 · 2',
  })
  assert.equal(display(start, result).show, false)
  assert.equal(start.states.get('search'), '待查')
  assert.equal(ready().values.get('answer'), '')
})

test('ordered guards pick the first matching rule, support self-loops and roll back failed rule assignments', () => {
  const start = ready()
  const loop = button({ machine: 'search', event: '增加' })
  const once = step(start, loop)
  assert.equal(once.logic.states.get('search'), '待查')
  assert.equal(once.logic.values.get('qty'), 2)
  assert.equal(step(once.logic, loop).logic.values.get('qty'), 3)
  const draft = structuredClone(design)
  draft.machines[0].rules[1].set = { qty: '20', price: '1/0' }
  const source = input(createLogic(draft), query, '申请')
  const blocked = step(source, submit)
  assert.equal(blocked.allowed, false)
  assert.equal(blocked.logic, source)
  assert.match(blocked.message, /零/)
})

test('new requests clear previous results and errors, failure never partially applies mappings or navigates', () => {
  const done = settle(step(ready(), submit).logic, submit, response).logic
  const again = step(done, submit).logic
  assert.equal(again.values.get('answer'), '')
  assert.equal(again.values.get('total'), 0)
  const failed = settle(again, submit, undefined, '超时')
  assert.equal(failed.allowed, false)
  assert.equal(failed.logic.values.get('error'), '超时')
  assert.equal(failed.logic.states.get('search'), '失败')
  const retry = step(failed.logic, submit).logic
  assert.equal(retry.values.get('error'), '')
  assert.equal(settle(retry, submit, response).allowed, true)
  let accessed = false
  const accessor = {
    get count() {
      accessed = true
      return 2
    },
  }
  for (const bad of [
    {},
    { ...response, meta: {} },
    { ...response, meta: { count: '2' } },
    { ...response, meta: { count: Infinity } },
    { ...response, meta: { count: 0 } },
    { ...response, meta: accessor },
    { ...response, meta: Object.create({ count: 2 }) },
    { ...response, items: [{ title: null }] },
    { ...response, items: [{ title: '长'.repeat(5001) }] },
  ]) {
    const failure = settle(retry, submit, bad)
    assert.equal(failure.allowed, false)
    assert.equal(failure.logic.values.get('answer'), '')
    assert.equal(failure.logic.values.get('total'), 0)
    assert.equal(failure.logic.states.get('search'), '失败')
    assert.equal(failure.logic.values.get('error'), failure.message)
  }
  assert.equal(accessed, false)
})

test('failed requests recover a retryable state if failure event is absent or cannot run', () => {
  for (const failure of [undefined, '收到']) {
    const layer = button({ ...submit.effect, request: { ...request, failure } })
    const pending = step(ready(), layer)
    const error = settle(pending.logic, layer, null, '不可用')
    assert.equal(error.allowed, false)
    assert.equal(error.logic.states.get('search'), '待查')
    assert.equal(error.logic.values.get('error'), '不可用')
    assert.equal(step(error.logic, layer).allowed, true)
  }
  const plain = button({ request: { api: 'get-item', map: { answer: 'items.0.title' } } })
  const state = step(ready(), plain)
  assert.deepEqual(state.params, {})
  assert.equal(settle(state.logic, plain, response).logic.values.get('answer'), '推荐文章')
})

test('preflight validates typed references, ordered rules and connector paths without evaluating expressions', () => {
  assert.equal(validateLogic(design), undefined)
  const check = (change) => {
    const copy = structuredClone(design)
    change(copy)
    assert.equal(typeof validateLogic(copy), 'string')
  }
  check((d) => d.variables.push(variable('search', false)))
  check((d) => d.variables.push(variable('constructor', 1)))
  check((d) => d.variables.push(variable('v'.repeat(41), '')))
  check((d) => (d.variables[0].initial = NaN))
  check((d) => (d.variables[0].name = ' '.repeat(9)))
  check((d) => (d.machines[0].rules[0].guard = 'qty'))
  check((d) => (d.machines[0].rules[0].to = '不存在'))
  check((d) => (d.machines[0].rules[2].event = 'invalid event'))
  check((d) => (d.machines[0].rules[0].set = { search: 'query' }))
  check((d) => d.machines[0].states.push('待查'))
  for (const effect of [
    {},
    { show: '1' },
    { text: 'missing' },
    { bind: 'ok' },
    { bind: 'qty', event: '查询', machine: 'search' },
    { machine: 'search' },
    { machine: 'search', event: 'missing' },
    { event: '查询' },
    { transition: { kind: 'scale', duration: 79 } },
    { transition: { kind: 'spin', duration: 300 } },
    { request: { api: 'constructor' } },
    { request: { api: 'run', success: '收到' } },
    { request: { api: 'run', error: 'price' } },
    { request: { api: 'run', error: 'query', map: { query: 'a' } } },
    { request: { api: 'run', params: { constructor: 'qty' } } },
    { request: { api: 'run', map: { search: 'stage' } } },
    ...[
      '',
      'items.01',
      'items..x',
      'x.'.repeat(16) + 'x',
      'x'.repeat(257),
      '__proto__.x',
      'x.constructor',
      'items[0]',
    ].map((path) => ({ request: { api: 'run', map: { qty: path } } })),
  ])
    check((d) => (d.pages[0].elements[0].effect = effect))
  const lazy = structuredClone(design)
  lazy.pages[0].elements[0].effect = { text: '1/0' }
  assert.equal(validateLogic(lazy), undefined)
})
