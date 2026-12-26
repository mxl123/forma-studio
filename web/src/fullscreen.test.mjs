import test from 'node:test'
import assert from 'node:assert/strict'
import { autoPresent, installed, requestScreen, exitScreen, fullscreenRequest } from './fullscreen.ts'

function device(width, touch, standalone = false) {
  return {
    navigator: { maxTouchPoints: touch ? 5 : 0, standalone },
    matchMedia: (q) => ({ matches: q.includes('max-width') && width <= 1366 }),
  }
}
test('only auto-present on phone and tablet touch layouts', () => {
  assert.equal(autoPresent(device(390, true)), true)
  assert.equal(autoPresent(device(932, true)), true)
  assert.equal(autoPresent(device(1366, true)), true)
  assert.equal(autoPresent(device(520, false)), false)
  assert.equal(autoPresent(device(1920, true)), false)
  assert.equal(installed(device(390, true, true)), true)
  assert.equal(installed(device(390, true)), false)
})
test('native request runs inside the gesture, hides browser UI and exits only its own screen', async () => {
  let request,
    exits = 0
  const doc = {
    async exitFullscreen() {
      exits++
      this.fullscreenElement = null
    },
  }
  const root = {
    ownerDocument: doc,
    async requestFullscreen(options) {
      request = options
      doc.fullscreenElement = this
    },
  }
  const pending = requestScreen(root)
  assert.deepEqual(request, { navigationUI: 'hide' })
  assert.equal(await pending, true)
  assert.equal(await exitScreen({ ownerDocument: doc }), true)
  assert.equal(exits, 0)
  assert.equal(await exitScreen(root), true)
  assert.equal(exits, 1)
})
test('support a WebKit document without relying on video-only playback', async () => {
  const doc = {
    webkitExitFullscreen() {
      this.webkitFullscreenElement = null
    },
  }
  const root = {
    ownerDocument: doc,
    webkitRequestFullscreen() {
      doc.webkitFullscreenElement = this
    },
  }
  assert.equal(await requestScreen(root), true)
  assert.equal(await exitScreen(root), true)
  assert.equal(doc.webkitFullscreenElement, null)
})
test('missing API, explicit refusal and rejected requests all preserve window mode', async () => {
  let calls = 0
  const el = {
    ownerDocument: { fullscreenEnabled: false },
    requestFullscreen() {
      calls++
      throw Error('denied')
    },
  }
  assert.equal(await requestScreen(el), false)
  assert.equal(calls, 0)
  el.ownerDocument.fullscreenEnabled = true
  assert.equal(await requestScreen(el), false)
  assert.equal(calls, 1)
  assert.equal(await requestScreen({ ownerDocument: {} }), false)
  assert.equal(await requestScreen({ ownerDocument: {}, requestFullscreen: async () => {} }), false)
})

test('a browser rejection allows a fresh explicit gesture but never an automatic second attempt', async () => {
  let attempts = 0
  const doc = { fullscreenEnabled: true }
  const el = {
    ownerDocument: doc,
    async requestFullscreen() {
      if (++attempts === 1) throw Error('not granted')
      doc.fullscreenElement = el
    },
  }
  assert.equal(await requestScreen(el), false)
  assert.equal(typeof fullscreenRequest(el), 'function')
  assert.equal(attempts, 1)
  assert.equal(await requestScreen(el), true)
  assert.equal(attempts, 2)
  assert.equal(await requestScreen(el), true)
  assert.equal(attempts, 2)
  assert.equal(fullscreenRequest({ ownerDocument: {} }), undefined)
  assert.equal(fullscreenRequest({ ...el, ownerDocument: { fullscreenEnabled: false } }), undefined)
  const webkit = { ownerDocument: {}, webkitRequestFullscreen() {} }
  assert.equal(typeof fullscreenRequest(webkit), 'function')
  webkit.ownerDocument.webkitFullscreenEnabled = false
  assert.equal(fullscreenRequest(webkit), undefined)
})
