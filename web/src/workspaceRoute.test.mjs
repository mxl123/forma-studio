import test from 'node:test'
import assert from 'node:assert/strict'
import { projectEntry, workspaceLink, workspaceRoute } from './workspaceRoute.ts'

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

test('regular project entry starts with the brief without repurposing existing links or samples', () => {
  assert.deepEqual(projectEntry('p1'), { view: 'doc', href: '#project/p1/doc' })
  assert.deepEqual(projectEntry('p1', 'design'), { view: 'design', href: '#project/p1' })
  assert.deepEqual(projectEntry('p1', 'delivery'), { view: 'delivery', href: '#project/p1/delivery' })
  assert.deepEqual(projectEntry('sample'), { view: 'design', href: '#sample' })
  assert.deepEqual(projectEntry('sample-travel'), { view: 'design', href: '#sample/travel' })
  assert.equal(projectEntry().href, '')
  assert.equal(workspaceRoute('#share/key').view, 'design')
  assert.equal(workspaceRoute('#project/p1').view, 'design')
})
