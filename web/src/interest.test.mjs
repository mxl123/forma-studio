import test from 'node:test'
import assert from 'node:assert/strict'
import { interestDesign, interestDoc } from './interest.ts'
import { activate, createPlayback, present, visible } from './behavior.ts'

test('the template keeps its references and renders every interest combination on one board', () => {
  const design = interestDesign()
  const [edit, plan] = design.pages
  assert.equal(design.pages.length, 2)
  for (const p of design.pages) assert.ok(interestDoc.includes('](#page/' + p.id + ')'))
  const find = (id) => edit.elements.find((l) => l.id === id)
  const options = edit.elements.filter((l) => l.behavior?.kind === 'option')
  const submit = find('submit')
  const saved = plan.elements.find((l) => l.id === 'selection')
  const again = plan.elements.find((l) => l.id === 'again')
  assert.equal(submit.link, plan.id)
  assert.equal(again.link, edit.id)
  assert.equal(options.length, 8)
  const base = createPlayback(design)
  const blank = activate(base, find('clear')).playback
  let passed = 0
  for (let mask = 0; mask < 256; mask++) {
    const picks = options.filter((_, i) => mask & (1 << i))
    let state = blank
    for (const [n, option] of [...picks].reverse().entries()) {
      const result = activate(state, option)
      assert.equal(result.allowed, n < 5)
      if (n >= 5) assert.equal(result.playback, state)
      state = result.playback
    }
    const count = Math.min(picks.length, 5)
    const eligible = count >= 3 && mask !== 7
    assert.equal(present(state, find('count')).layer.text, '已选 ' + count + ' / 5')
    assert.equal(visible(state, find('clear')), !!count)
    assert.equal(visible(state, find('discard')), mask !== 7)
    assert.equal(present(state, submit).disabled, !eligible)
    const save = activate(state, submit)
    assert.equal(save.allowed, eligible)
    if (!eligible || picks.length > 5) continue
    ++passed
    const names = picks.map((l) => l.text).join('、')
    assert.equal(present(save.playback, saved).layer.text, names)
    const back = activate(save.playback, again).playback
    assert.equal(present(back, submit).disabled, true)
    const restored = activate(activate(back, find('clear')).playback, find('discard')).playback
    for (const option of options) assert.equal(present(restored, option).pressed, picks.includes(option))
  }
  // C(8,3) + C(8,4) + C(8,5) less the unchanged initial choice.
  assert.equal(passed, 181)
  assert.equal(present(base, saved).layer.text, '基础科学、医药卫生、工业技术')
})
