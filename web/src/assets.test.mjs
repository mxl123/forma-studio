import test from 'node:test'
import assert from 'node:assert/strict'
import { assetURL, collectFiles } from './assets.ts'

test('design, mobile presentation, document and handoff resolve the same scoped image', async (t) => {
  const original = globalThis.location
  t.after(() => {
    if (original === undefined) delete globalThis.location
    else globalThis.location = original
  })
  const src = '/api/projects/project_1/assets/image-3'
  for (const suffix of ['', '/edit', '/doc', '/delivery']) {
    globalThis.location = { hash: '#project/project_1' + suffix }
    assert.equal(assetURL(src), src, suffix)
    assert.equal(assetURL('/api/projects/project_11/assets/image-3'), undefined)
    globalThis.location = { hash: '#share/snapshot_2' + suffix }
    assert.equal(assetURL(src), '/api/shared/snapshot_2/assets/image-3', suffix)
  }
  for (const hash of [
    '#project/project_1/unknown',
    '#project/project_1/../doc',
    '#share/abc/other',
    '#admin',
    '#project/project_2',
  ]) {
    globalThis.location = { hash }
    assert.equal(assetURL(src), undefined, hash)
  }
  globalThis.location = { hash: '#project/project_1/delivery' }
  assert.equal(assetURL('https://outside.invalid/image.webp'), undefined)
  assert.equal(assetURL('/images/alps.webp'), '/images/alps.webp')
  assert.equal(assetURL(src + '?scope=other'), undefined)
  await assert.rejects(collectFiles({ id: 'project_2', document: '![x](' + src + ')' }, true), /其他项目/)
})

test('embedded attachments use a pinned share for document and full exports', async (t) => {
  const prior = globalThis.location,
    reader = globalThis.FileReader
  t.after(() => {
    if (prior === undefined) delete globalThis.location
    else globalThis.location = prior
    if (reader === undefined) delete globalThis.FileReader
    else globalThis.FileReader = reader
  })
  globalThis.FileReader = class {
    readAsDataURL() {
      this.result = 'data:image/png;base64,ZA=='
      this.onload()
    }
  }
  const request = t.mock.method(
    globalThis,
    'fetch',
    async () => new Response('d', { headers: { 'content-type': 'image/png' } }),
  )
  const a = '/api/projects/a/assets/a1',
    b = '/api/projects/a/assets/a2'
  const detail = {
    id: 'a',
    document: '![x](' + a + ')',
    design: { pages: [{ elements: [{ src: a }, { src: b }] }] },
  }
  globalThis.location = { hash: '#share/T_1/doc' }
  assert.deepEqual(Object.keys(await collectFiles(detail, true)), [a])
  globalThis.location = { hash: '#share/T_1/delivery' }
  assert.deepEqual(Object.keys(await collectFiles(detail)), [a, b])
  assert.deepEqual(
    request.mock.calls.map((c) => c.arguments[0]),
    ['/api/shared/T_1/assets/a1', '/api/shared/T_1/assets/a1', '/api/shared/T_1/assets/a2'],
  )
})
