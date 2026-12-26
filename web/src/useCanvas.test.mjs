import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createCanvasSession } from './useCanvas.ts'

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

function setup(t, respond) {
  const previous = globalThis.fetch
  globalThis.window = Object.assign(new EventTarget(), { setTimeout })
  globalThis.document = new EventTarget()
  const methods = []
  const options = {
    enabled: true,
    base: { version: 1, id: 'p1', design: design() },
    onChange() {},
    onError() {},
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
