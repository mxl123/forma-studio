import assert from 'node:assert/strict'
import test from 'node:test'
import { filterGrants, grantScopes, projectGrantLimit, toggleProject } from './projectGrants.ts'

test('personal grants keep the current project and stop at twenty distinct projects', () => {
  const current = 'here'
  const ids = [current]
  assert.deepEqual(toggleProject(ids, current, current), ids)
  const both = toggleProject(ids, 'there', current)
  assert.deepEqual(both, ['here', 'there'])
  assert.deepEqual(toggleProject(both, 'there', current), ids)
  const full = Array.from({ length: 20 }, (_, n) => 'p' + n)
  assert.equal(projectGrantLimit, full.length)
  assert.deepEqual(toggleProject(full, 'extra'), full)
  assert.deepEqual(toggleProject(full, full[0]), full.slice(1))
  assert.deepEqual(toggleProject(ids, current), [])
})

test('common scopes never exceed the least privileged selected role', () => {
  const write = [{ role: 'owner' }, { role: 'editor' }]
  assert.deepEqual(grantScopes([]), [])
  assert.deepEqual(grantScopes(write), ['read', 'comment', 'edit'])
  assert.deepEqual(grantScopes([...write, { role: 'commenter' }]), ['read', 'comment'])
  assert.deepEqual(grantScopes([{ role: 'viewer' }, ...write]), ['read'])
  assert.deepEqual(grantScopes([...write, { role: 'unknown' }]), ['read'])
})

test('filtering does not change selections and review includes selections hidden by a search', () => {
  const first = { id: 'app-123', title: 'Mobile' }
  const second = { id: 'app-456', title: 'Mobile' }
  const projects = [first, second]
  const selected = [second.id]
  assert.deepEqual(filterGrants(projects, selected, ' APP-123 ', false), [first])
  assert.deepEqual(filterGrants(projects, selected, 'mobile', false), projects)
  assert.deepEqual(filterGrants(projects, selected, '123', true), [second])
  assert.deepEqual(selected, ['app-456'])
})
