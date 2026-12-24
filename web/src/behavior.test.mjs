import { test } from 'node:test'
import assert from 'node:assert/strict'
import { activate, createPlayback, present, visible } from './behavior.ts'

const group = { id: 'interests', name: '感兴趣的活动', min: 2, max: 3, requireChange: true }
function bound(kind, text = '', id = kind, options = {}) {
  return { id, text, behavior: { group: group.id, kind, ...options } }
}
const hike = bound('option', '徒步', 'hike', { initial: true })
const swim = bound('option', '游泳', 'swim')
const bike = bound('option', '骑行', 'bike')
const run = { ...bound('option', '跑步', 'run'), link: 'detail' }
const hikeAgain = bound('option', '去徒步', 'copy', { value: 'hike' })
const submit = { ...bound('submit', '保存并继续'), link: 'detail' }
const count = bound('count')
const values = bound('values', '请选择')
const saved = bound('saved', '暂无')
const hint = bound('hint')
function example(config = {}) {
  return {
    groups: [{ ...group, ...config }],
    pages: [
      { id: 'edit', elements: [hike, swim, bike, run, submit, count, values, hint] },
      { id: 'detail', elements: [hikeAgain, saved] },
    ],
  }
}
const label = (playback, layer) => present(playback, layer).layer.text
function click(playback, layer) {
  const next = activate(playback, layer)
  assert.equal(next.allowed, true)
  return next.playback
}

test('same logical option displays once, tracks every copy, and does not change the design or another viewer', () => {
  const design = example()
  const original = structuredClone(design)
  const start = createPlayback(design)
  assert.deepEqual(present(start, hikeAgain), {
    interactive: true,
    pressed: true,
    layer: { ...hikeAgain, bg: '#194b40', color: '#ffffff' },
  })
  assert.equal(label(start, count), '已选 1 / 3')
  assert.equal(label(start, values), '徒步')
  assert.equal(label(start, saved), '徒步')
  const next = click(start, hikeAgain)
  assert.equal(present(next, hike).pressed, false)
  assert.equal(present(next, hikeAgain).pressed, false)
  assert.equal(label(next, values), '请选择')
  assert.equal(label(start, values), '徒步')
  assert.equal(label(createPlayback(design), values), '徒步')
  assert.deepEqual(design, original)
})

test('invalid submit and overflowing option prevent navigation, but selection can always shrink', () => {
  const start = createPlayback(example())
  assert.equal(present(start, submit).disabled, true)
  assert.equal(label(start, hint), '还需选择 1 个')
  assert.deepEqual(activate(start, submit), { allowed: false, playback: start, message: label(start, hint) })
  const enough = click(start, bike)
  assert.equal(label(enough, hint), '可以提交')
  assert.equal(present(enough, submit).disabled, false)
  const full = click(enough, swim)
  assert.equal(label(full, values), '徒步、游泳、骑行')
  assert.match(label(full, hint), /上限/)
  assert.equal(present(full, run).interactive, true)
  const overflow = activate(full, run)
  assert.equal(overflow.allowed, false)
  assert.equal(overflow.playback, full)
  assert.match(overflow.message, /最多选择 3 个/)
  assert.equal(label(click(click(full, swim), run), values), '徒步、骑行、跑步')
})

test('submit updates the baseline, change validation compares sets, clear, discard and reset have separate meanings', () => {
  const initial = createPlayback(example())
  const edit = click(initial, swim)
  const commit = click(edit, submit)
  assert.equal(label(edit, saved), '徒步')
  assert.equal(label(commit, saved), '徒步、游泳')
  assert.equal(label(commit, hint), '选择未更改')
  assert.equal(present(commit, submit).disabled, true)
  const reordered = click(click(commit, hike), hikeAgain)
  assert.equal(activate(reordered, submit).allowed, false)
  const modified = click(click(commit, hike), bike)
  assert.equal(present(modified, submit).disabled, false)
  const empty = click(modified, bound('clear'))
  assert.equal(label(empty, values), '请选择')
  assert.equal(label(empty, saved), '徒步、游泳')
  const restored = click(empty, bound('discard'))
  assert.equal(label(restored, values), '徒步、游泳')
  const reset = click(restored, bound('reset'))
  assert.equal(label(reset, values), '徒步')
  assert.equal(label(reset, saved), '徒步')
})

test('single selection replaces atomically and can be toggled off, with custom pressed colors', () => {
  const activeBg = '#abcdef'
  const activeColor = '#121212'
  const initial = createPlayback(example({ min: 0, max: 1, requireChange: false, activeBg, activeColor }))
  assert.equal(present(initial, submit).disabled, false)
  const changed = click(initial, bike)
  assert.equal(present(changed, hike).pressed, false)
  assert.deepEqual(present(changed, bike).layer, { ...bike, bg: activeBg, color: activeColor })
  const empty = click(click(changed, bike), submit)
  assert.equal(label(empty, values), '请选择')
  assert.equal(label(empty, saved), '暂无')
})

test('only bound layers expand known placeholders once, automatic displays keep empty fallbacks', () => {
  const start = createPlayback(example())
  const edit = click(start, swim)
  const custom = bound('count', '{{count}}/{{max}} · 至少 {{min}} · {{values}}（之前 {{saved}}）{{unknown}}')
  assert.equal(label(edit, custom), '2/3 · 至少 2 · 徒步、游泳（之前 徒步）{{unknown}}')
  assert.equal(label(edit, bound('submit', '完成 ({{count}})')), '完成 (2)')
  assert.equal(label(edit, bound('hint', '已选 {{count}} 项')), '已选 2 项')
  assert.equal(label(edit, { text: custom.text }), custom.text)
  const design = example()
  design.pages[0].elements[0] = { ...hike, text: '徒步 {{count}}' }
  assert.equal(label(createPlayback(design), values), '徒步')
  design.pages[0].elements[0] = { ...hike, text: '🌲'.repeat(2500) }
  const expanded = label(createPlayback(design), bound('values', '{{values}}'.repeat(500)))
  assert.ok(expanded.length <= 5000)
  assert.ok(expanded.isWellFormed())
  assert.ok(expanded.endsWith('…'))
})

test('old links and display links work, missing groups block links, read-only displays stay passive', () => {
  const legacy = createPlayback({ pages: [] })
  const link = { link: 'detail' }
  assert.deepEqual(present(legacy, link), { layer: link, interactive: true })
  assert.equal(click(legacy, link), legacy)
  assert.equal(present(legacy, submit).disabled, true)
  assert.equal(activate(legacy, submit).allowed, false)
  const start = createPlayback(example())
  for (const layer of [count, hint, values, saved]) {
    assert.equal(present(start, layer).interactive, false)
    assert.equal(present(start, { ...layer, ...link }).interactive, true)
    assert.equal(click(start, { ...layer, ...link }), start)
  }
})

const shown = (state, condition, value) =>
  visible(state, { visibleWhen: { group: group.id, condition, value } })

test('visibility follows current values, including cross-page copies and removed options', () => {
  const state = createPlayback(example())
  assert.equal(visible(state, { text: '无条件' }), true)
  assert.equal(shown(state, 'selected', 'hike'), true)
  assert.equal(shown(state, 'unselected', 'hike'), false)
  const empty = click(state, hikeAgain)
  assert.equal(shown(empty, 'selected', 'hike'), false)
  assert.equal(shown(empty, 'unselected', 'hike'), true)
  assert.equal(shown(empty, 'selected', 'removed'), false)
  assert.equal(shown(empty, 'unselected', 'removed'), true)
  assert.equal(shown(state, 'selected'), false)
  assert.equal(shown(state, 'unselected'), false)
  assert.equal(shown(state, 'filled', 'invalid-extra-value'), false)
  const missing = createPlayback({ pages: [] })
  for (const c of ['empty', 'invalid', 'unchanged', 'unselected']) {
    assert.equal(shown(missing, c, c === 'unselected' ? 'hike' : undefined), false)
  }
})

test('valid matches submit, changed compares against the last saved set, and empty is independent', () => {
  const verify = (state, { valid, changed, empty }) => {
    assert.equal(shown(state, 'valid'), valid)
    assert.equal(shown(state, 'invalid'), !valid)
    assert.equal(shown(state, 'changed'), changed)
    assert.equal(shown(state, 'unchanged'), !changed)
    assert.equal(shown(state, 'empty'), empty)
    assert.equal(shown(state, 'filled'), !empty)
    assert.equal(present(state, submit).disabled, !valid)
    assert.equal(activate(state, submit).allowed, valid)
  }
  const unchanged = { valid: false, changed: false, empty: false }
  const edited = { valid: true, changed: true, empty: false }
  const start = createPlayback(example())
  verify(start, unchanged)
  const draft = click(start, bike)
  verify(draft, edited)
  const saved = click(draft, submit)
  verify(saved, unchanged)
  verify(click(click(saved, hike), hikeAgain), unchanged)
  verify(click(click(saved, hike), swim), edited)
  const empty = click(saved, bound('clear'))
  verify(empty, { valid: false, changed: true, empty: true })
  verify(click(empty, bound('discard')), unchanged)
  verify(click(empty, bound('reset')), unchanged)
  const optional = createPlayback(example({ min: 0, requireChange: false }))
  verify(click(optional, bound('clear')), { valid: true, changed: true, empty: true })
})

test('stale activation of a hidden layer cannot trigger navigation or a state change', () => {
  const state = createPlayback(example())
  const visibleWhen = { group: group.id, condition: 'selected', value: 'bike' }
  const link = { link: 'detail', visibleWhen }
  const button = { ...bound('clear'), ...link }
  assert.deepEqual(activate(state, link), { playback: state, allowed: false })
  assert.deepEqual(activate(state, button), { playback: state, allowed: false })
  const next = click(state, bike)
  assert.equal(click(next, link), next)
  assert.equal(shown(click(next, button), 'empty'), true)
})

test('maximum canvas size uses independent group IDs and option IDs including prototype keys', () => {
  const groups = Array.from({ length: 64 }, (_, i) => ({
    ...group,
    id: i === 0 ? '__proto__' : i === 1 ? 'constructor' : String(i),
    max: 100,
  }))
  const pages = Array.from({ length: 50 }, (_, i) => ({
    elements: Array.from({ length: 300 }, (_, j) => ({
      id: String(j),
      text: String(j),
      behavior: {
        kind: 'option',
        group: groups[j % 64].id,
        value: j < 64 ? 'toString' : String(j),
        initial: i === 49 && j === 0,
      },
    })),
  }))
  const initial = createPlayback({ groups, pages })
  const edited = click(initial, pages[0].elements[1])
  for (const page of pages) {
    page.elements.forEach((layer, index) => assert.equal(present(edited, layer).pressed, index <= 1))
  }
  assert.equal(present(initial, pages[0].elements[1]).pressed, false)
  assert.equal(present(click(edited, pages[0].elements[0]), pages[49].elements[1]).pressed, true)
})

test('local actions and asynchronous actions with no page link pass the same activation gate as links', () => {
  const playback = createPlayback(example())
  for (const effect of [
    { set: { seats: 'seats + 1' } },
    { request: { api: 'book' } },
    { machine: 'order', event: 'cancel' },
  ]) {
    for (const layer of [{ effect }, { ...count, effect }]) {
      assert.equal(present(playback, layer).interactive, true)
      assert.equal(activate(playback, layer).allowed, true)
      assert.equal(
        activate(playback, { ...layer, visibleWhen: { group: group.id, condition: 'empty' } }).allowed,
        false,
      )
    }
  }
  assert.equal(activate(playback, { effect: { text: 'seats' } }).allowed, false)
})
