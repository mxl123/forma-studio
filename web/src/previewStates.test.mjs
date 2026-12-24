import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createLogic, display, validateLogic } from './logic.ts'
import { previewStates, validPreview } from './previewStates.ts'

const design = {
  pages: [
    {
      id: 'home',
      name: '选择房型',
      elements: [
        {
          id: 'origin',
          effect: {
            show: "booking == '待提交'",
            machine: 'booking',
            event: '提交',
            request: { api: 'book' },
          },
        },
        {
          id: 'success',
          effect: { show: "booking == '已完成'", enable: "drawer == '打开'", text: "booking + ' ' + drawer" },
        },
      ],
    },
  ],
  variables: [{ id: 'attempts', name: '提交次数', initial: 0 }],
  machines: [
    {
      id: 'booking',
      name: '预订',
      initial: '待提交',
      states: ['待提交', '已完成'],
      rules: [
        { from: '待提交', event: '提交', to: '已完成', guard: 'false', set: { attempts: 'attempts + 1' } },
      ],
    },
    { id: 'drawer', name: '侧栏', initial: '关闭', states: ['关闭', '打开'], rules: [] },
  ],
}
const [source, success] = design.pages[0].elements

test('state preview controls visibility, text and enabled state without executing events, requests or assignments', () => {
  const before = structuredClone(design)
  assert.equal(validateLogic(design), undefined)
  const runtime = createLogic(design)
  const booking = previewStates(runtime, new Map([['booking', '已完成']]))
  assert.equal(display(booking, source).show, false)
  assert.equal(display(booking, success).show, true)
  assert.equal(display(booking, success).enabled, false)
  const both = previewStates(
    runtime,
    new Map([
      ['booking', '已完成'],
      ['drawer', '打开'],
    ]),
  )
  assert.equal(display(both, success).text, '已完成 打开')
  assert.equal(display(both, success).enabled, true)
  assert.equal(both.values.get('attempts'), 0)
  assert.equal(both.states.get('booking'), '已完成')
  assert.equal(display(runtime, source).show, true)
  assert.equal(display(runtime, success).show, false)
  assert.equal(runtime.states.get('booking'), '待提交')
  assert.deepEqual(design, before)
  assert.equal(previewStates(runtime, new Map()), runtime)
})

test('reset, undo and collaborator changes drop only stale state overrides', () => {
  const both = new Map([
    ['booking', '已完成'],
    ['drawer', '打开'],
  ])
  assert.equal(validPreview(design.machines, both), both)
  const closed = validPreview(design.machines, new Map(both).set('drawer', '关闭'))
  assert.deepEqual([...closed], [['booking', '已完成']])
  const renamed = [{ ...design.machines[0], states: ['待提交', '结束'] }, design.machines[1]]
  assert.deepEqual([...validPreview(renamed, both)], [['drawer', '打开']])
  assert.equal(validPreview(undefined, both).size, 0)
  const logic = previewStates(
    createLogic(design),
    new Map([
      ['booking', '失效'],
      ['attempts', '打开'],
    ]),
  )
  assert.equal(logic.states.get('booking'), '待提交')
  assert.equal(logic.context.get('attempts'), 0)
})
