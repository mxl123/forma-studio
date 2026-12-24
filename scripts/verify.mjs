// Run the shipping executable on loopback with an isolated database. No test
// accounts or generated projects are ever written to the user's database.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { createServer } from 'node:net'
import { once } from 'node:events'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { setTimeout as sleep } from 'node:timers/promises'
import { invitationDesign, invitationDoc } from '../web/src/invitation.ts'
import { makePrototype } from '../web/src/protoData.ts'

const probe = createServer()
probe.listen(0, '127.0.0.1')
await once(probe, 'listening')
const addr = '127.0.0.1:' + probe.address().port
const origin = 'http://' + addr
probe.close()
await once(probe, 'close')
const dir = await mkdtemp(join(tmpdir(), 'forma-check-'))
const code = randomBytes(20).toString('hex')
const server = spawn('./bin/forma', [], {
  env: {
    ...process.env,
    FORMA_DB: join(dir, 'test.db'),
    FORMA_ORIGIN: origin,
    FORMA_ADDR: addr,
    FORMA_REGISTRATION_CODE: code,
  },
  stdio: 'inherit',
})
const exit = once(server, 'exit')
async function call(path, body, cookie, method = body ? 'POST' : 'GET', want = 200) {
  const res = await fetch(origin + path, {
    method,
    headers: { Origin: origin, 'Content-Type': 'application/json', Cookie: cookie ?? '' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(8000),
  })
  const data = await res.json()
  assert.equal(res.status, want, path + ' ' + (data.error || ''))
  return { data, cookie: res.headers.get('set-cookie')?.split(';')[0] }
}
try {
  for (let i = 0; i < 100; i++) {
    if (server.exitCode !== null) throw Error('server stopped')
    try {
      if ((await fetch(origin + '/healthz')).ok) break
    } catch {}
    await sleep(50)
  }
  const index = await (await fetch(origin)).text()
  assert.match(index, /Forma/)
  const app = await fetch(origin + index.match(/src="(\/assets\/[^"]+.js)"/)[1])
  assert.equal(app.status, 200)
  await app.arrayBuffer()
  const register = (name) => call('/api/register', { code, name, password: randomBytes(24).toString('hex') })
  const { cookie } = await register('主创')
  const guest = await register('研发')
  const document = '用于验证的示例内容。'.repeat(300)
  let path
  for (const name of ['invitation', 'h5', 'web', 'app']) {
    const kind = name === 'invitation' ? 'app' : name
    const design = name === 'invitation' ? invitationDesign() : makePrototype(kind)
    const body = name === 'invitation' ? invitationDoc : document
    const { data } = await call('/api/projects', { kind, design, document: body, title: '示例 ' + name }, cookie)
    assert.equal(data.document, body)
    path = '/api/projects/' + data.id
    assert.deepEqual(data.design, JSON.parse(JSON.stringify(design)))
    await call(path, undefined, guest.cookie, 'GET', 404)
    await call(path + '/members', { name: '研发', role: 'commenter' }, cookie)
    await call(
      path + '/threads',
      {
        baseVersion: 1,
        body: '请补充空状态',
        anchor: { type: 'page', pageId: design.pages[0].id, x: 0.3, y: 0.2 },
      },
      guest.cookie,
    )
    await call(path + '/status', { baseVersion: 1, status: 'review' }, guest.cookie, 'POST', 403)
    await call(path + '/status', { baseVersion: 1, status: 'review' }, cookie)
    await call(path + '/status', { baseVersion: 1, status: 'approved' }, cookie, 'POST', 409)
    const { data: threads } = await call(path + '/threads', undefined, cookie)
    await call(path + '/threads/' + threads[0].id + '/resolve', { resolved: true }, cookie)
    await call(path + '/status', { baseVersion: 1, status: 'approved' }, cookie)
    const {
      data: { token },
    } = await call(path + '/shares', { baseVersion: 1, days: 1 }, cookie)
    const shared = await call('/api/shared/' + token)
    assert.equal(shared.data.status, 'approved')
    assert.equal(shared.data.author, '')
    const { data: links } = await call(path + '/shares', undefined, cookie)
    await call(path + '/shares/' + links[0].id, undefined, cookie, 'DELETE')
    await call('/api/shared/' + token, undefined, undefined, 'GET', 404)
    console.log(name, 'passed: template, isolation, review, approval, sharing and revocation')
  }
  const read = () => call(path, undefined, guest.cookie)
  const { data } = await read()
  console.log('Read payload', Buffer.byteLength(JSON.stringify(data)), 'bytes')
  const samples = []
  await Promise.all(
    Array.from({ length: 8 }, async () => {
      for (let i = 0; i < 100; i++) {
        const t = performance.now()
        const response = await read()
        samples.push(performance.now() - t)
        assert.equal(response.data.id, data.id)
      }
    }),
  )
  samples.sort((a, b) => a - b)
  console.log(
    '800 loopback reads, 8 workers. Median',
    samples[399].toFixed(2),
    'ms, p95',
    samples[759].toFixed(2),
    'ms.',
  )
} finally {
  if (server.exitCode === null) server.kill('SIGTERM')
  await exit
  await rm(dir, { recursive: true, force: true })
}
