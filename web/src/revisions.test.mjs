import { test } from 'node:test'
import assert from 'node:assert/strict'
import { exportData, mergeDraft } from './revisions.ts'

const base = {
  id: 'one',
  title: 'Trip',
  version: 1,
  document: 'first',
  design: { pages: [] },
  status: 'approved',
}
const local = { ...base, document: 'rewritten' }
const remote = { ...base, design: { pages: [{ id: 'detail' }] }, version: 2, status: 'draft', role: 'viewer' }
test('a draft cannot carry a previous approval', () => {
  const draft = exportData(local, true)
  assert.equal(draft.version, undefined)
  assert.equal(draft.baseVersion, 1)
  assert.equal(draft.status, 'draft')
  assert.equal(exportData(base, false).status, 'approved')
})
test('merge preserves independent changes and latest access', () => {
  const { result, conflicts } = mergeDraft(base, local, remote)
  assert.deepEqual(conflicts, [])
  assert.equal(result.document, local.document)
  assert.equal(result.design, remote.design)
  assert.equal(result.role, 'viewer')
  assert.equal(result.version, 2)
})
test('same field edits need a conscious selection, equal changes converge', () => {
  const next = { ...remote, document: 'edited by AI' }
  assert.deepEqual(mergeDraft(base, local, next).conflicts, ['document'])
  assert.equal(mergeDraft(base, local, next, { document: 'local' }).result.document, local.document)
  assert.equal(mergeDraft(base, local, next, { document: 'remote' }).result.document, next.document)
  assert.deepEqual(mergeDraft(base, local, { ...next, document: local.document }).conflicts, [])
})
test('unrelated projects can never be merged', () => {
  assert.throws(() => mergeDraft(base, local, { ...remote, id: 'two' }))
})
