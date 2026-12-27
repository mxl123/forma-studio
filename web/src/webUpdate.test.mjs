import assert from 'node:assert/strict'
import test from 'node:test'
import { buildChanged, reloadOnce, webBuild } from './webUpdate.ts'

const page = (js = 'A', css = 'styles') => ({
  querySelector(selector) {
    return selector.startsWith('script')
      ? { getAttribute: () => js && '/assets/index-' + js + '.js' }
      : { getAttribute: () => css && '/assets/index-' + css + '.css' }
  },
})

test('a switched entry or stylesheet signals a new build, an incomplete page never does', () => {
  const current = webBuild(page('kC2-eqxw'))
  assert.ok(current)
  assert.equal(buildChanged(current, webBuild(page('CsJ0GzD4'))), true)
  assert.equal(buildChanged(current, webBuild(page('kC2-eqxw', 'new'))), true)
  assert.equal(buildChanged(current, current), false)
  assert.equal(buildChanged(current, webBuild(page(''))), false)
  assert.equal(buildChanged('', current), false)
  assert.equal(webBuild(page('../dev')), '')
  assert.equal(buildChanged(current, webBuild(page('kC2-eqxw', ''))), false)
})

test('transition reload preserves the route and cannot loop even when replicas alternate', () => {
  const state = new Map()
  const storage = { getItem: (k) => state.get(k), setItem: (k, v) => state.set(k, v) }
  let reloads = 0
  const reload = () => reloads++
  assert.equal(
    reloadOnce(() => storage, reload, 100000),
    true,
  )
  assert.equal(
    reloadOnce(() => storage, reload, 101000),
    false,
  )
  assert.equal(reloads, 1)
  assert.equal(
    reloadOnce(() => storage, reload, 200000),
    true,
  )
  assert.equal(reloads, 2)
})

test('failed storage cannot start an unguarded automatic reload', () => {
  const disabled = () => {
    throw Error('disabled')
  }
  assert.equal(reloadOnce(disabled, assert.fail, 100000), false)
  assert.equal(
    reloadOnce(() => ({ getItem: () => null, setItem: disabled }), assert.fail, 100000),
    false,
  )
})
