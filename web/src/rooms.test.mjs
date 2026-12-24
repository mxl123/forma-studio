import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createLogic, display, validateLogic } from './logic.ts'
import { createPlayback, present, activate } from './behavior.ts'

test('the imported reservation project exposes its same-page actions and agrees with the operator catalog', () => {
  const example = (name) =>
    JSON.parse(readFileSync(new URL('../../docs/examples/' + name + '.json', import.meta.url)))
  const { design } = example('rooms')
  const catalog = example('rooms-connectors')
  assert.equal(validateLogic(design), undefined)
  const logic = createLogic(design)
  const playback = createPlayback(design)
  const operations = []
  for (const page of design.pages) {
    for (const layer of page.elements) {
      assert.ok(layer.x + layer.w <= page.width && layer.y + layer.h <= page.height, layer.id)
      const effect = layer.effect
      if (effect?.request) {
        const { api, params } = effect.request
        operations.push(api)
        assert.deepEqual(Object.keys(params).sort(), catalog.find((c) => c.id === api).params.sort())
      }
      if (display(logic, layer).interactive) {
        assert.equal(present(playback, layer).interactive, true, layer.id)
        assert.equal(activate(playback, layer).allowed, true, layer.id)
      }
    }
  }
  assert.deepEqual(operations.sort(), ['book', 'cancel', 'slots'])
})
