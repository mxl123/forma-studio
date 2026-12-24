import test from 'node:test'
import assert from 'node:assert/strict'
import { makePage } from './protoData.ts'
import { changePages, pageChangeAllowed } from './pageActions.ts'

const start = makePage('app', 'start', '主页')
const edit = makePage('h5', 'edit', '选课')
const end = makePage('web', 'end', '完成')
const option = { id: 'course', type: 'button', behavior: { kind: 'option', group: 'course' }, link: 'edit' }
const submit = { id: 'submit', type: 'button', link: 'end', effect: { set: { total: 'total + 1' } } }
edit.elements = [option, submit]
start.elements = [
  { id: 'enter', type: 'button', link: 'edit', effect: { transition: { kind: 'left', duration: 240 } } },
]
const original = {
  pages: [start, edit, end],
  groups: [{ id: 'course', min: 1, max: 3, name: '课程' }],
  variables: [{ id: 'total', name: '总数', initial: 0 }],
}
const ids = (d) => d.pages.map((p) => p.id)

test('inserting next to the target inherits its device and keeps the original intact', () => {
  const result = changePages(original, 'edit', 'insert')
  assert.deepEqual(ids(result.design), ['start', 'edit', result.focus, 'end'])
  assert.deepEqual(result.design.pages[2], makePage('h5', result.focus))
  assert.deepEqual(ids(original), ['start', 'edit', 'end'])
})
test('duplicate scopes self links to the new page and preserves choice values, other links and effects', () => {
  const { design, focus } = changePages(original, 'edit', 'duplicate')
  assert.deepEqual(ids(design), ['start', 'edit', focus, 'end'])
  const copy = design.pages[2]
  assert.equal(copy.name, '选课 副本')
  assert.deepEqual(copy.elements, [{ ...option, link: focus }, submit])
  assert.equal(design.groups, original.groups)
  assert.equal(design.variables, original.variables)
  assert.equal(design.pages[0].elements[0].link, 'edit')
  assert.equal(edit.elements[0].link, 'edit')
})
test('deleting removes every inbound link without dropping other effects or changing the source', () => {
  const { design, focus } = changePages(original, 'edit', 'delete')
  assert.deepEqual(ids(design), ['start', 'end'])
  assert.equal(focus, 'end')
  assert.equal('link' in design.pages[0].elements[0], false)
  assert.equal(design.pages[0].elements[0].effect, start.elements[0].effect)
  assert.equal(start.elements[0].link, 'edit')
  assert.equal(changePages(original, 'end', 'delete').focus, 'edit')
})
test('moves resolve stable IDs against the complete latest order, even for filtered rows', () => {
  const reordered = changePages(original, 'edit', 'up').design
  assert.deepEqual(ids(reordered), ['edit', 'start', 'end'])
  assert.deepEqual(ids(changePages(reordered, 'start', 'down').design), ['edit', 'end', 'start'])
  assert.equal(changePages(reordered, 'edit', 'up'), undefined)
  assert.equal(changePages(original, 'end', 'down'), undefined)
  assert.equal(changePages(original, 'removed', 'duplicate'), undefined)
})
test('renaming trims whitespace and refuses blank, too long or stale names', () => {
  const rename = (name, previous = '选课') => changePages(original, 'edit', { name, previous })
  assert.equal(rename('  科目  ').design.pages[1].name, '科目')
  assert.equal(rename('  '), undefined)
  assert.equal(rename('甲'.repeat(81)), undefined)
  assert.equal(rename('冲突', '旧名字'), undefined)
  const long = rename('📘'.repeat(80)).design
  assert.equal(Array.from(changePages(long, 'edit', 'duplicate').design.pages[2].name).length, 80)
})
test('page limits apply equally to disabled menus and dispatched commands', () => {
  const full = { pages: Array.from({ length: 50 }, (_, i) => makePage('app', String(i))) }
  for (const action of ['insert', 'duplicate']) {
    assert.equal(pageChangeAllowed(action, 10, 50), false)
    assert.equal(changePages(full, '10', action), undefined)
  }
  assert.equal(changePages({ pages: [edit] }, 'edit', 'delete'), undefined)
})

test('dragging pages addresses the drop edge by ID and leaves unseen pages and their links intact', () => {
  const drop = (source, target, edge) => changePages(original, source, { target, edge })
  // During search only start and end might be visible.
  const moved = drop('start', 'end', 'before')
  assert.deepEqual(ids(moved.design), ['edit', 'start', 'end'])
  assert.equal(moved.focus, 'start')
  assert.equal(moved.design.pages[1], start)
  assert.equal(moved.design.pages[1].elements[0].link, 'edit')
  assert.deepEqual(ids(drop('start', 'end', 'after').design), ['edit', 'end', 'start'])
  assert.deepEqual(ids(drop('end', 'start', 'before').design), ['end', 'start', 'edit'])
  assert.deepEqual(ids(drop('end', 'start', 'after').design), ['start', 'end', 'edit'])
  assert.deepEqual(ids(original), ['start', 'edit', 'end'])
})

test('drops after collaborator changes never recreate missing pages or append no-op undo entries', () => {
  const drop = (source, target, edge) => changePages(original, source, { target, edge })
  assert.equal(drop('removed', 'end', 'before'), undefined)
  assert.equal(drop('start', 'removed', 'after'), undefined)
  assert.equal(drop('edit', 'edit', 'before'), undefined)
  assert.equal(drop('edit', 'start', 'after'), undefined)
  assert.equal(drop('edit', 'end', 'before'), undefined)
  const reordered = changePages(original, 'end', 'up').design
  assert.deepEqual(ids(changePages(reordered, 'start', { target: 'end', edge: 'after' }).design), [
    'end',
    'start',
    'edit',
  ])
})
