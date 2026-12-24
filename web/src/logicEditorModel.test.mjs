import { test } from 'node:test'
import assert from 'node:assert/strict'
import { references } from './expressions.ts'
import { createLogic, display, input, settle, step, validateLogic } from './logic.ts'
import {
  adjustRule,
  changeEventMachine,
  connectorIssue,
  newMachine,
  nextId,
  patchLayer,
  preset,
  putPair,
  renameState,
  usedBy,
  withEffect,
} from './logicEditorModel.ts'

const button = { type: 'button', id: 'book', text: '预订', link: 'review' }
const base = {
  pages: [
    { id: 'list', name: '列表', elements: [button] },
    { id: 'review', name: '确认', elements: [button] },
  ],
}
const first = (d) => d.pages[0].elements[0]

test('motion and presets only change the intended layer and do not overwrite navigation', () => {
  const motion = { kind: 'left', duration: 280 }
  const draft = patchLayer(base, 'list', button.id, { transition: motion })
  const next = preset(draft, 'list', first(draft), 'counter')
  assert.equal(validateLogic(next), undefined)
  assert.equal(next.pages[1], base.pages[1])
  assert.equal(first(next).link, 'review')
  assert.deepEqual(first(next).effect.transition, motion)
  assert.equal(first(base).effect, undefined)
  const state = step(createLogic(next), first(next))
  assert.equal(display(state.logic, first(next)).text, '次数 1')
  assert.deepEqual(withEffect(first(draft), { transition: undefined }), button)
})

test('toggle and input presets use independent typed values', () => {
  const on = preset(base, 'list', button, 'toggle')
  assert.equal(display(step(createLogic(on), first(on)).logic, first(on)).text, '已开启')
  const field = { type: 'input', id: 'price' }
  const form = { pages: [{ id: 'form', elements: [field] }] }
  for (const kind of ['input', 'number']) {
    const d = preset(form, 'form', field, kind)
    assert.equal(validateLogic(d), undefined)
    const state = input(createLogic(d), first(d), '45')
    assert.equal(state.values.get(first(d).effect.bind), kind === 'input' ? '45' : 45)
  }
})

test('response mapping and retry preset preserve per-page configuration through failure and success', () => {
  const form = {
    ...base,
    variables: [
      { id: 'room', name: '名称', initial: '' },
      { id: 'message', name: '错误', initial: '' },
    ],
  }
  const req = { api: 'detail', params: { id: '31' }, map: { room: 'items.0.title' }, error: 'message' }
  const one = patchLayer(form, 'list', 'book', { request: req })
  const d = preset(one, 'list', first(one), 'request')
  const l = first(d)
  assert.equal(validateLogic(d), undefined)
  const opening = step(createLogic(d), l)
  assert.deepEqual(opening.params, { id: 31 })
  assert.equal(opening.logic.states.get('flow'), '提交中')
  const failed = settle(opening.logic, l, null, '没有网络')
  assert.equal(failed.logic.states.get('flow'), '失败')
  assert.equal(failed.logic.values.get('message'), '没有网络')
  const result = settle(step(failed.logic, l).logic, l, { items: [{ title: '海景房' }] })
  assert.equal(result.logic.values.get('room'), '海景房')
  assert.equal(result.logic.values.get('message'), '')
  assert.equal(result.logic.states.get('flow'), '已完成')
  assert.deepEqual(withEffect(l, changeEventMachine(l.effect, '')).effect, { request: req })
})

test('identifier protection finds cross-page bindings, request maps and rule expressions', () => {
  const v = { id: 'flow', name: '金额', initial: 0 }
  const machines = [newMachine({ variables: [v] }, 'toggle')]
  assert.equal(machines[0].id, 'flow2')
  assert.equal(nextId({ variables: [v], machines }, 'flow'), 'flow3')
  machines[0].rules[0].guard = 'flow > 1'
  const d = { ...base, variables: [v], machines }
  assert.match(usedBy(d, v, references), /规则 1/)
  for (const effect of [
    { set: { flow: '1' } },
    { text: 'flow' },
    { enable: 'flow > 0' },
    { request: { api: 'a', map: { flow: 'amount' } } },
    { request: { api: 'b', params: { p: 'flow' } } },
  ]) {
    assert.match(usedBy(patchLayer(d, 'review', 'book', effect), v, references), /确认/)
  }
  assert.equal(usedBy({ ...base, variables: [v] }, v, references), undefined)
})

test('renaming and reordering preserve transitions and their original snapshot', () => {
  const old = newMachine(base, 'toggle')
  const next = renameState(old, 0, '收起')
  assert.equal(next.initial, '收起')
  assert.equal(next.rules[0].from, '收起')
  assert.equal(next.rules[1].to, '收起')
  assert.equal(old.initial, '关闭')
  assert.deepEqual(adjustRule(next, 1, 'up').rules, [next.rules[1], next.rules[0]])
  assert.deepEqual(adjustRule(next, 0, 'remove').rules, [next.rules[1]])
})

test('configured connector requires exactly its parameters, an unpublished API can still be drafted', () => {
  const connectors = [{ id: 'detail', name: '房型', params: ['id'] }]
  const given = (params) => patchLayer(base, 'list', 'book', { request: { api: 'detail', params } })
  assert.match(connectorIssue(given({}), connectors, base), /id/)
  assert.match(connectorIssue(given({ id: '31', extra: '1' }), connectors, base), /extra/)
  assert.equal(connectorIssue(given({ id: '31' }), connectors, base), undefined)
  assert.equal(connectorIssue(given({}), [], base), undefined)
  assert.equal(putPair({ room: 'name' }, 'room'), undefined)
})
