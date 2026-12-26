import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createCanvasSession, layerPatch } from './useCanvas.ts'

const design = (name = '原画板', text = '原文') => ({
  pages: [
    {
      id: 'p',
      name,
      width: 390,
      height: 844,
      device: 'app',
      elements: [{ id: 'x', type: 'text', text, x: 0, y: 0, w: 80, h: 24 }],
    },
  ],
})

function setup(t, respond, extra = {}) {
  const previous = globalThis.fetch
  globalThis.window = Object.assign(new EventTarget(), { setTimeout })
  globalThis.document = new EventTarget()
  const methods = []
  const options = {
    enabled: true,
    base: { version: 1, id: 'p1', design: design() },
    onChange() {},
    onError() {},
    ...extra,
  }
  const state = {}
  const session = createCanvasSession(
    options,
    { current: options },
    (msg) => (state.issue = msg),
    (c) => (state.conflict = c),
    (p) => (state.pending = p),
  )
  globalThis.fetch = async (url, opts) => {
    methods.push(opts.method)
    const reply = await respond(opts.method, opts.body && JSON.parse(opts.body), url)
    return reply instanceof Response ? reply : Response.json(reply)
  }
  const stop = session.start()
  t.after(() => {
    stop()
    globalThis.fetch = previous
    delete globalThis.window
    delete globalThis.document
  })
  return { session, methods, state }
}

test('local edits use one conditional write each and an acknowledged save does no extra reads', async (t) => {
  const { session, methods, state } = setup(t, (method, body) =>
    method === 'GET' ? { version: 1, revision: 0 } : { revision: body.revision + 1 },
  )
  await session.flush()
  for (let i = 0; i < 3; i++) {
    const next = design('第' + i + '页')
    session.edit(next)
    assert.deepEqual(await session.flush(), { revision: i + 1, design: next })
    assert.equal(state.pending, false)
  }
  assert.equal((await session.flush()).revision, 3)
  assert.deepEqual(methods, ['GET', 'POST', 'POST', 'POST'])
})
test('concurrent write without notification pulls then rebases before retry', async (t) => {
  let first = true
  const { session, methods } = setup(t, (method, body) => {
    if (method === 'GET')
      return first
        ? { version: 1, revision: 0 }
        : { version: 1, revision: 1, design: design('原画板', '团队文字') }
    if (first) {
      first = false
      return Response.json({ error: '共享画布有新改动' }, { status: 409 })
    }
    assert.equal(body.revision, 1)
    assert.deepEqual(body.design, design('本地', '团队文字'))
    return { revision: 2 }
  })
  await session.flush()
  session.edit(design('本地'))
  assert.deepEqual(await session.flush(), { revision: 2, design: design('本地', '团队文字') })
  assert.deepEqual(methods, ['GET', 'POST', 'GET', 'POST'])
})
test('invalidations while writing trigger another read and conflicting changes block a save', async (t) => {
  let stage = 0
  const { session, methods, state } = setup(t, (method) => {
    if (stage++ === 0) return { version: 1, revision: 0 }
    if (method === 'POST') {
      window.dispatchEvent(new Event('forma:canvas'))
      session.edit(design('本地又改'))
      return { revision: 1 }
    }
    return { version: 1, revision: 2, design: design('来自同事'), author: '同事' }
  })
  await session.flush()
  session.edit(design('本地'))
  await assert.rejects(session.flush(), /冲突/)
  assert.equal(state.conflict.author, '同事')
  assert.deepEqual(methods, ['GET', 'POST', 'GET'])
  session.resolve('team')
  assert.deepEqual(await session.flush(), { revision: 2, design: design('来自同事') })
})
test('lost acknowledgement reads current revision before sending again', async (t) => {
  let wrote = false
  const { session, methods } = setup(t, (method) => {
    if (method === 'GET')
      return wrote ? { version: 1, revision: 1, design: design('已写入') } : { version: 1, revision: 0 }
    wrote = true
    throw new Error('offline')
  })
  await session.flush()
  session.edit(design('已写入'))
  await assert.rejects(session.flush(), /连接失败/)
  assert.equal((await session.flush()).revision, 1)
  assert.deepEqual(methods, ['GET', 'POST', 'GET'])
})

function largeDesign() {
  const src = design().pages[0]
  return {
    pages: Array.from({ length: 10 }, (_, p) => ({
      ...src,
      id: 'p' + p,
      elements: Array.from({ length: 100 }, (_, i) => ({ ...src.elements[0], id: 'e' + i })),
    })),
  }
}

test('negotiated edits send just the changed layers, preserving conditional writes', async (t) => {
  const base = largeDesign()
  const writes = []
  const { session } = setup(
    t,
    (method, body) => {
      if (method === 'GET') return { version: 1, revision: 0 }
      writes.push(body)
      return { revision: body.revision + 1 }
    },
    { layerPatches: true, base: { version: 1, id: 'big', design: base } },
  )
  await session.flush()
  const next = structuredClone(base)
  next.pages[3].elements[5].x = 10
  session.edit(next)
  assert.deepEqual(await session.flush(), { revision: 1, design: next })
  assert.deepEqual(writes[0], {
    baseVersion: 1,
    revision: 0,
    layerPatch: { page: 3, pageId: 'p3', layers: [next.pages[3].elements[5]] },
  })
  const two = structuredClone(next)
  two.pages[3].elements[6].text = 'new'
  two.pages[3].elements[7].y = 20
  session.edit(two)
  await session.flush()
  assert.deepEqual(writes[1].layerPatch.layers, two.pages[3].elements.slice(6, 8))
  assert.equal(writes[1].revision, 1)
  const reordered = structuredClone(two)
  reordered.pages[3].elements.reverse()
  session.edit(reordered)
  await session.flush()
  assert.deepEqual(writes[2].design, reordered)
})

test('layer patches never discard structural or document-level changes', () => {
  const base = largeDesign()
  assert.equal(layerPatch(design(), design('x')), undefined)
  for (const mutate of [
    (d) => d.pages.reverse(),
    (d) => d.pages.pop(),
    (d) => d.pages[1].elements.reverse(),
    (d) => d.pages[1].elements.pop(),
    (d) => (d.pages[1].elements[0].id = 'replaced'),
    (d) => (d.pages[1].name = 'new'),
    (d) => (d.pages[0].elements[0].y = 30),
    (d) => (d.groups = []),
    (d) => (d.machines = []),
    (d) => (d.variables = []),
    (d) => d.pages[1].elements.slice(0, 33).forEach((l) => (l.w = 11)),
    (d) => d.pages[1].elements.slice(0, 6).forEach((l) => (l.text = '图'.repeat(4096))),
  ]) {
    const next = structuredClone(base)
    next.pages[1].elements[0].x = 44
    mutate(next)
    assert.equal(layerPatch(base, next), undefined)
  }
})
test('a node which rejects the patch body receives the full conditional write only after a 400', async (t) => {
  const base = largeDesign()
  const sent = []
  const { session } = setup(
    t,
    (method, body) => {
      if (method === 'GET') return { version: 1, revision: 0 }
      sent.push(body)
      return body.layerPatch
        ? Response.json({ error: 'unknown field' }, { status: 400 })
        : { revision: body.revision + 1 }
    },
    { layerPatches: true, base: { version: 1, id: 'big', design: base } },
  )
  await session.flush()
  const next = structuredClone(base)
  next.pages[1].elements[0].x = 55
  session.edit(next)
  await session.flush()
  const second = structuredClone(next)
  second.pages[1].elements[0].x = 56
  session.edit(second)
  await session.flush()
  assert.deepEqual(
    sent.map((x) => [x.revision, !!x.layerPatch, !!x.design]),
    [
      [0, true, false],
      [0, false, true],
      [1, false, true],
    ],
  )
})
test('old servers receive full writes even for a single layer in large documents', async (t) => {
  const base = largeDesign()
  const writes = []
  const { session } = setup(
    t,
    (method, body) => {
      if (method === 'GET') return { version: 1, revision: 0 }
      writes.push(body)
      return { revision: 1 }
    },
    { base: { version: 1, id: 'big', design: base } },
  )
  await session.flush()
  const next = structuredClone(base)
  next.pages[1].elements[0].x = 55
  session.edit(next)
  await session.flush()
  assert.equal(writes.length, 1)
  assert.deepEqual(writes[0].design, next)
})

test('a rejected patch pulls and merges other layers instead of replacing the draft', async (t) => {
  const base = largeDesign()
  const remote = structuredClone(base)
  remote.pages[1].elements[1].text = '同事的更新'
  const next = structuredClone(base)
  next.pages[1].elements[0].x = 55
  let writes = []
  const { session, methods } = setup(
    t,
    (method, body) => {
      if (method === 'GET')
        return writes.length ? { version: 1, revision: 1, design: remote } : { version: 1, revision: 0 }
      writes.push(body)
      if (writes.length === 1) return Response.json({ error: '共享画布有新改动' }, { status: 409 })
      return { revision: 2 }
    },
    { layerPatches: true, base: { version: 1, id: 'big', design: base } },
  )
  await session.flush()
  session.edit(next)
  const saved = await session.flush()
  assert.equal(saved.revision, 2)
  assert.equal(saved.design.pages[1].elements[0].x, 55)
  assert.equal(saved.design.pages[1].elements[1].text, '同事的更新')
  assert.deepEqual(methods, ['GET', 'POST', 'GET', 'POST'])
  assert.deepEqual(
    writes.map((x) => [x.revision, !!x.layerPatch, x.layerPatch?.layers.length]),
    [
      [0, true, 1],
      [1, true, 1],
    ],
  )
})
