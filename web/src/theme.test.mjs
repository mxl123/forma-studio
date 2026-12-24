import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { runInNewContext } from 'node:vm'

const source = readFileSync(new URL('../public/theme.js', import.meta.url), 'utf8')
const key = 'forma:theme'

function boot(stored, dark = false, blocked = false) {
  const window = new EventTarget()
  const media = Object.assign(new EventTarget(), { matches: dark })
  window.matchMedia = () => media
  const dataset = {}
  const storage = new Map([[key, stored]])
  const get = (name) => storage.get(name)
  const context = { window, document: { documentElement: { dataset } } }
  Object.defineProperty(context, 'localStorage', {
    get() {
      if (blocked) throw Error('Storage is disabled')
      return { getItem: get, setItem: (name, value) => storage.set(name, value) }
    },
  })
  runInNewContext(source, context)
  return {
    dataset,
    stored: () => storage.get(key),
    choose: (detail) => window.dispatchEvent(new CustomEvent(key, { detail })),
    prefer(dark) {
      media.matches = dark
      media.dispatchEvent(new Event('change'))
    },
    elsewhere(value) {
      if (value === null) storage.clear()
      else storage.set(key, value)
      window.dispatchEvent(Object.assign(new Event('storage'), { key: value === null ? null : key }))
    },
  }
}

test('the initial document is dark and loads the same-origin preference script before the app', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8')
  assert.match(html, /<html[^>]+data-theme="dark"/)
  assert.match(html, /<meta name="color-scheme" content="dark">/)
  assert.match(html, /<script src="\/theme\.js"><\/script>[\s\S]*<\/head>/)
})
test('a light OS cannot override a missing or invalid preference and boot never writes one', () => {
  for (const value of [null, '', 'unknown', 'DARK', 'constructor']) {
    const app = boot(value)
    assert.deepEqual(app.dataset, { appearance: 'dark', theme: 'dark' })
    assert.equal(app.stored(), value)
    app.prefer(true)
    app.prefer(false)
    assert.equal(app.dataset.theme, 'dark')
  }
})
test('explicit light and dark choices survive OS changes and system stays live', () => {
  for (const value of ['light', 'dark']) {
    const app = boot(value, value === 'light')
    app.prefer(true)
    app.prefer(false)
    assert.deepEqual(app.dataset, { appearance: value, theme: value })
  }
  const app = boot('system')
  assert.equal(app.dataset.theme, 'light')
  app.prefer(true)
  assert.deepEqual(app.dataset, { appearance: 'system', theme: 'dark' })
  app.choose('light')
  assert.equal(app.stored(), 'light')
  assert.equal(app.dataset.theme, 'light')
  app.elsewhere('dark')
  assert.equal(app.dataset.theme, 'dark')
  app.elsewhere('light')
  assert.equal(app.dataset.theme, 'light')
  app.elsewhere(null)
  assert.equal(app.dataset.theme, 'dark')
})
test('blocked storage falls back to dark and the switch works for the current session', () => {
  const app = boot('light', false, true)
  assert.equal(app.dataset.theme, 'dark')
  app.choose('light')
  assert.equal(app.dataset.theme, 'light')
  app.choose('system')
  app.prefer(true)
  assert.deepEqual(app.dataset, { appearance: 'system', theme: 'dark' })
  app.choose('dark')
  app.prefer(false)
  assert.equal(app.dataset.theme, 'dark')
})
