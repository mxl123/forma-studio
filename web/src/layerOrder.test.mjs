import assert from 'node:assert/strict'
import test from 'node:test'
import { expanded, sortLayers } from './layerOrder.ts'
import { makePage } from './protoData.ts'

function stack(...rows) {
  return {
    ...makePage('app', 'demo'),
    elements: rows.reverse().map((row) => ({
      type: 'rect',
      x: 0,
      y: 0,
      w: 40,
      h: 40,
      ...(typeof row === 'string' ? { id: row } : row),
    })),
  }
}
const visible = (page) =>
  page.elements
    .map((l) => l.id)
    .reverse()
    .join('')

test('placing a layer before a row puts it above that row in the reversed paint stack', () => {
  const page = stack('a', 'b', 'c', 'd')
  const first = sortLayers(page, ['d'], 'a', 'before')
  assert.equal(visible(first), 'dabc')
  assert.equal(visible(sortLayers(page, ['a'], 'd', 'after')), 'bcda')
  assert.equal(visible(sortLayers(page, ['c'], 'a', 'after')), 'acbd')
  assert.equal(visible(page), 'abcd')
  assert.equal(first.elements.at(-1), page.elements[0])
})
test('moves an unordered multi-selection as a block with original paint order', () => {
  const page = stack('a', 'b', 'c', 'd', 'e')
  assert.equal(visible(sortLayers(page, ['d', 'b'], 'a', 'before')), 'bdace')
  assert.equal(visible(sortLayers(page, ['b', 'd'], 'e', 'after')), 'acebd')
  assert.equal(sortLayers(page, ['d', 'b'], 'b', 'before'), page)
})
test('group members move together, and target groups cannot be split', () => {
  const page = stack(
    { id: 'a', groupId: 'one' },
    { id: 'b', groupId: 'one' },
    'c',
    { id: 'd', groupId: 'two' },
    { id: 'e', groupId: 'two' },
  )
  assert.deepEqual(expanded(page, ['a', 'd', 'a']), ['e', 'd', 'b', 'a'])
  assert.equal(visible(sortLayers(page, ['b'], 'd', 'after')), 'cdeab')
  assert.equal(visible(sortLayers(page, ['e'], 'b', 'before')), 'deabc')
  assert.equal(sortLayers(page, ['a'], 'b', 'after'), page)
})
test('locks, missing rows, and redundant drops never produce a partial move or a new history item', () => {
  const page = stack('a', { id: 'b', groupId: 'g', locked: true }, { id: 'c', groupId: 'g' }, 'd')
  assert.equal(sortLayers(page, ['a', 'c'], 'd', 'after'), page)
  assert.equal(sortLayers(page, ['a', 'removed'], 'd', 'after'), page)
  assert.equal(sortLayers(page, ['d'], 'removed', 'before'), page)
  assert.equal(sortLayers(page, ['a'], 'c', 'before'), page)
  assert.equal(sortLayers(page, [], 'c', 'before'), page)
  assert.equal(visible(sortLayers(page, ['d'], 'b', 'before')), 'adbc')
})
