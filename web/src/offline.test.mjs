import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { isAbsolute } from 'node:path'
import { playerAssets, playerBundle } from './offline/build.mjs'
import { packShow, showHTML, unpackShow } from './offline/format.ts'
import { invitationDesign } from './invitation.ts'
import { makePrototype } from './protoData.ts'
import { imageData } from './assets.ts'

test('the Vite player plugin watches local inputs by absolute path', async () => {
  const plugin = playerBundle()
  const files = []
  await plugin.load.call(
    { addWatchFile: (file) => files.push(file) },
    plugin.resolveId('virtual:forma-player'),
  )
  assert.ok(files.length > 0)
  assert.ok(files.every(isAbsolute))
})

test('the standalone player packages each image once and can restore the original artboards', async () => {
  const design = makePrototype('app')
  const original = structuredClone(design)
  const fetched = new Set()
  const payload = await packShow('旅行', 'v8', design, async (src) => {
    assert.match(src, /^\/images\/[a-z]+\.webp$/)
    assert.ok(!fetched.has(src))
    fetched.add(src)
    return (
      'data:image/webp;base64,' +
      (await readFile(new URL('../public' + src, import.meta.url))).toString('base64')
    )
  })
  assert.ok(fetched.size > 1)
  assert.equal(Object.keys(payload.images).length, fetched.size)
  assert.doesNotMatch(JSON.stringify(payload), /\/images\/[a-z]+\.webp/)
  assert.deepEqual(design, original)
  const unpacked = unpackShow(JSON.parse(JSON.stringify(payload)))
  for (const page of unpacked.design.pages) {
    for (const layer of page.elements)
      if (layer.type === 'image') assert.match(layer.src, /^data:image\/webp;base64,/)
  }
})
test('offline data retains the interaction model and excludes hidden layers and connector mappings', async () => {
  const design = invitationDesign()
  const text = '</script> & <中文>'
  const layers = design.pages[0].elements
  layers.push({ id: 'hidden', hidden: true, type: 'text', text: 'private-hidden-text' })
  layers.push({
    id: 'input',
    type: 'button',
    text,
    effect: {
      request: { api: 'private-name', params: { key: 'private-value' } },
      transition: { kind: 'up', duration: 200 },
    },
  })
  const data = await packShow(text, 'v1', design, async () => assert.fail())
  const { assets, inputs } = await playerAssets()
  const html = showHTML(data, assets)
  assert.doesNotMatch(html, /private-hidden-text|private-name|private-value/)
  assert.ok(
    !inputs.some(
      (f) => f.includes('Workspace.tsx') || f.includes('PrototypeLogic.tsx') || f.includes('Account.tsx'),
    ),
  )
  assert.doesNotMatch(html, /<script[^>]*src=|<link[^>]*stylesheet/)
  const encoded = html.match(/<script id="model" type="application\/json">([^<]+)<\/script>/)[1]
  const result = JSON.parse(encoded)
  assert.equal(result.title, text)
  assert.equal(result.design.pages[0].elements.at(-1).text, text)
  assert.deepEqual(result.design.groups, design.groups)
  assert.deepEqual(result.design.pages[0].elements.at(-1).effect, {
    request: { api: 'offline' },
    transition: { kind: 'up', duration: 200 },
  })
  const script = html.match(/<script>([\s\S]+)<\/script>/)[1]
  assert.equal(createHash('sha256').update(script).digest('base64'), assets.hash)
  assert.ok(html.includes("script-src 'sha256-" + assets.hash + "'"))
  assert.match(html, /default-src 'none'/)
  assert.doesNotMatch(html, /unsafe-eval/)
})
test('a missing, foreign or unsupported image does not produce a partial presentation', async () => {
  const design = makePrototype('app')
  await assert.rejects(
    packShow('demo', 'v1', design, async () => 'data:text/plain;base64,ZA=='),
    /图片格式/,
  )
  await assert.rejects(imageData('project-a', 'https://other.invalid/file.webp'), /其他项目/)
  await assert.rejects(
    packShow('demo', 'v1', design, async () => {
      throw Error('expired')
    }),
    /expired/,
  )
})
