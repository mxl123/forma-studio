import assert from 'node:assert/strict'
import { test } from 'node:test'
import { api, expectUser } from './core.ts'

test('a stale workspace can be detected on authenticated requests without leaking it to guest routes', async (t) => {
  const calls = []
  t.mock.method(globalThis, 'fetch', async (path, { headers }) => {
    calls.push([path, headers['X-Forma-User'], headers['X-Forma-Workspace']])
    return Response.json({})
  })
  expectUser({ id: 'user' }, 'workspace-a')
  await api('/projects', {})
  await api('/config')
  await api('/shared/link')
  expectUser({ id: 'other' })
  await api('/projects')
  expectUser(null)
  await api('/projects')
  assert.deepEqual(calls, [
    ['/api/projects', 'user', 'workspace-a'],
    ['/api/config', undefined, undefined],
    ['/api/shared/link', undefined, undefined],
    ['/api/projects', 'other', undefined],
    ['/api/projects', undefined, undefined],
  ])
})
