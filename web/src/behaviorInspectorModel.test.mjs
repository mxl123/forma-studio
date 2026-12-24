import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  editGroup,
  missingCondition,
  setVisibility,
  removeGroup,
  validateRule,
  staleBindings,
} from './behaviorInspectorModel.ts'
import { createPlayback } from './behavior.ts'

const group = { id: 'topics', name: '兴趣偏好', min: 1, max: 2 }
const option = { group: 'topics', kind: 'option', initial: true }
const layer = { id: 'cat', text: '摄影', link: 'finish' }
const form = { id: 'form', elements: [layer, { id: 'submit', link: 'finish' }] }
const finish = { id: 'finish', elements: [{ ...layer }] }
const empty = { pages: [form, finish] }

test('batch assignment changes checked layers only, preserves links and allows undo', () => {
  const choices = editGroup(empty, 'form', group, new Map([['cat', option]]))
  assert.equal(choices.pages[0].elements[0].link, 'finish')
  assert.equal(choices.pages[0].elements[1], form.elements[1])
  assert.equal(choices.pages[1], finish)
  assert.equal(layer.behavior, undefined)
  assert.equal(empty.groups, undefined)
  const unbound = editGroup(choices, 'form', group, new Map([['cat', undefined]]))
  assert.deepEqual(unbound.pages, empty.pages)
  assert.equal(choices.pages[0].elements[0].behavior, option)
})

test('mirrored initial values across pages count once, removing the group leaves jumps intact', () => {
  const all = editGroup(
    editGroup(empty, 'form', group, new Map([['cat', option]])),
    'finish',
    group,
    new Map([['cat', option]]),
  )
  const single = { ...group, max: 1 }
  const count = (d) => createPlayback(d).get('topics').initial.values.size
  assert.equal(validateRule(single, count(all)), undefined)
  const split = editGroup(all, 'finish', group, new Map([['cat', { ...option, value: 'cat2' }]]))
  assert.match(validateRule(single, count(split)), /默认选项/)
  assert.deepEqual(removeGroup(split, group.id), empty)
})

test('group constraints and stale assignments are checked before saving', () => {
  for (const invalid of [
    { name: ' ' },
    { name: '名'.repeat(61) },
    { min: -1 },
    { min: 2.5 },
    { min: 3 },
    { max: 0 },
    { max: 101 },
    { max: 2.5 },
  ])
    assert.ok(validateRule({ ...group, ...invalid }, 0))
  const changes = new Map([['cat', option]])
  assert.equal(staleBindings([layer], [{ ...layer, text: '运动' }], changes), false)
  assert.equal(staleBindings([layer], [{ ...layer, behavior: option }], changes), true)
  assert.equal(staleBindings([layer], [], changes), true)
})

test('changing a rule preserves other groups and remote layer edits', () => {
  const other = { ...group, id: 'sports', name: '运动' }
  const sports = { group: 'sports', kind: 'submit' }
  const first = editGroup(empty, 'form', other, new Map([['submit', sports]]))
  const second = editGroup(first, 'form', group, new Map([['cat', option]]))
  const update = editGroup(second, 'form', { ...group, requireChange: true }, new Map())
  assert.equal(update.groups.length, 2)
  assert.equal(update.pages[0], second.pages[0])
  assert.equal(update.groups[1].requireChange, true)
  assert.equal(
    staleBindings(
      [{ ...layer, behavior: option }],
      [{ ...layer, behavior: { initial: true, kind: 'option', group: 'topics' } }],
      new Map([['cat', undefined]]),
    ),
    false,
  )
  assert.deepEqual(removeGroup(update, group.id), first)
})

test('visibility conditions only carry an option for selected/unselected and can be cleared independently', () => {
  const bound = { ...layer, behavior: option }
  for (const condition of ['selected', 'unselected']) {
    assert.equal(setVisibility(bound, group.id, condition), bound)
    const configured = setVisibility(bound, group.id, condition, 'photo')
    assert.deepEqual(configured.visibleWhen, { group: group.id, condition, value: 'photo' })
    assert.deepEqual(setVisibility(configured), bound)
    for (const simple of ['empty', 'filled', 'valid', 'invalid', 'changed', 'unchanged'])
      assert.deepEqual(setVisibility(configured, group.id, simple, 'photo').visibleWhen, {
        group: group.id,
        condition: simple,
      })
  }
})

test('deleting a group clears conditions across pages without touching unrelated behaviors or links', () => {
  const sports = { ...group, id: 'sports', name: '运动' }
  const other = { ...option, group: sports.id }
  const first = setVisibility({ ...layer, behavior: other }, group.id, 'filled')
  const second = setVisibility({ ...layer, behavior: option }, sports.id, 'empty')
  const both = setVisibility({ ...layer, behavior: option }, group.id, 'valid')
  const d = {
    groups: [group, sports],
    pages: [
      { ...form, elements: [first, second] },
      { ...finish, elements: [both] },
    ],
  }
  const after = removeGroup(d, group.id)
  assert.deepEqual(after.pages[0].elements, [
    { ...layer, behavior: other },
    setVisibility(layer, sports.id, 'empty'),
  ])
  assert.deepEqual(after.pages[1].elements, [layer])
  assert.deepEqual(after.groups, [sports])
})

test('warn when another page will lose its last source option after editing a group', () => {
  const note = setVisibility(layer, group.id, 'selected', 'cat')
  const d = { pages: [form, { ...finish, elements: [note] }] }
  const withSource = editGroup(d, form.id, group, new Map([['cat', option]]))
  const warning = (design) => missingCondition(design, group.id, createPlayback(design).get(group.id).labels)
  assert.equal(warning(withSource), undefined)
  const without = editGroup(withSource, form.id, group, new Map([['cat', undefined]]))
  assert.equal(warning(without).layer, note)
})
