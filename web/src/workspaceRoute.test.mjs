import test from 'node:test'
import assert from 'node:assert/strict'
import { workspaceLink, workspaceRoute } from './workspaceRoute.ts'

test('deep links preserve the workspace key while navigating an editable project', () => {
  for (const view of ['design', 'edit', 'doc', 'delivery']) {
    const base = '#project/Ab_c-20'
    assert.deepEqual(workspaceRoute(workspaceLink(base, view)), {
      view,
      base,
      code: 'Ab_c-20',
      route: 'project',
    })
  }
  assert.equal(workspaceLink('#project/P', 'delivery'), '#project/P/delivery')
  for (const path of [
    '#project/a/invalid',
    '#project//doc',
    '#project/abc/..',
    '#project/p/doc/edit',
    '#sample',
    '#home',
  ])
    assert.equal(workspaceRoute(path), undefined)
})

test('read-only links never select editing and cannot be mistaken for a project route', () => {
  assert.equal(workspaceRoute('#share/Code/edit').view, 'design')
  assert.equal(workspaceLink('#share/Code', 'edit'), '#share/Code')
  assert.equal(workspaceRoute('#share/Code/doc').route, 'share')
  assert.equal(workspaceRoute('#share/Code/delivery').base, '#share/Code')
})
