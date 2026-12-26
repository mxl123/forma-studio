// Node 24. Run the shipping server in an isolated folder on loopback. Each
// actor has its own session and uses the same editing buffer as the web UI.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { randomBytes, randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { access, mkdtemp, rm } from 'node:fs/promises'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { parseArgs } from 'node:util'
import { LiveBuffer } from '../web/src/liveBuffer.ts'

const { values: options } = parseArgs({
  options: {
    binary: { type: 'string' },
    users: { type: 'string', default: '8' },
    rebase: { type: 'boolean', default: false },
    rounds: { type: 'string', default: '16' },
  },
})
const users = Number(options.users)
const rounds = Number(options.rounds)
assert(Number.isInteger(users) && users >= 2 && users <= 24, '--users must be 2..24')
assert(Number.isInteger(rounds) && rounds >= 1 && rounds <= 40, '--rounds must be 1..40 per phase')
const binary = options.binary ? resolve(options.binary) : resolve(import.meta.dirname, '../bin/forma')
await access(binary)

const probe = createServer()
probe.listen(0, '127.0.0.1')
await once(probe, 'listening')
const addr = '127.0.0.1:' + probe.address().port
probe.close()
await once(probe, 'close')
const origin = 'http://' + addr
const dir = await mkdtemp(join(tmpdir(), 'forma-collab-'))
const code = randomBytes(24).toString('hex')
const server = spawn(binary, [], {
  cwd: dir,
  stdio: 'ignore',
  env: {
    ...process.env,
    FORMA_DB: join(dir, 'collab.db'),
    FORMA_ADDR: addr,
    FORMA_ORIGIN: origin,
    FORMA_REGISTRATION_CODE: code,
  },
})
const closed = once(server, 'close').catch(() => {})
let stopping
function shutdown() {
  return (stopping ??= (async () => {
    if (server.exitCode === null && server.signalCode === null) server.kill('SIGTERM')
    await closed
    await rm(dir, { recursive: true, force: true })
  })())
}
for (const sig of ['SIGINT', 'SIGTERM'])
  process.once(sig, async () => {
    await shutdown()
    process.exit(1)
  })
async function ready() {
  await once(server, 'spawn')
  for (let n = 0; n < 150; n++) {
    if (server.exitCode !== null)
      throw Error('Forma stopped before ready. Build the production executable with make build.')
    try {
      const health = await fetch(origin + '/healthz', { signal: AbortSignal.timeout(1000) })
      if (health.ok && (await health.text()).trim() === 'ok') return
    } catch {}
    await sleep(50)
  }
  throw Error('Loopback server did not start')
}

async function register(index) {
  const name = ['产品', '交互', '客户端', '后端', '测试', '运营', '文案', '数据'][index] ?? '成员' + index
  const client = randomUUID()
  let cookie = '',
    identity = ''
  async function rpc(path, body, method = body ? 'POST' : 'GET', want = 200) {
    const res = await fetch(origin + '/api' + path, {
      method,
      redirect: 'error',
      signal: AbortSignal.timeout(15000),
      headers: {
        Origin: origin,
        'Content-Type': 'application/json',
        ...(cookie ? { Cookie: cookie, 'X-Forma-User': identity } : {}),
      },
      body: JSON.stringify(body),
    })
    const data = await res.json()
    assert.equal(res.status, want, method + ' ' + path + ' ' + (data.error ?? 'unexpected status'))
    if (path === '/register') cookie = res.headers.get('set-cookie')?.split(';')[0]
    return data
  }
  const account = await rpc('/register', { name, code, password: randomBytes(24).toString('base64url') })
  identity = account.id
  assert(cookie && identity)
  assert.deepEqual(await rpc('/me'), account)
  return { index, name, client, rpc, identity, editor: null }
}

const checkpoint = (person, n) => person.name + '已核对 ' + n + ' 项'
const common = '<!-- 交叉审阅区 -->'
const marker = (person) => '<!-- ' + person.name + '的意见 -->'
const concerns = [
  '移除范围',
  '多夹去重',
  '弱网恢复',
  '列表分页',
  '读写权限',
  '重复提交',
  '空白状态',
  '同名文章',
]
function makeDocument(people) {
  // A multi-section Chinese PRD with Markdown, line breaks and supplementary
  // characters. UTF-16 offsets differ from both UTF-8 and Unicode rune counts.
  const cases = Array.from(
    { length: 96 },
    (_, i) =>
      '### 验收 ' +
      (i + 1) +
      '　' +
      concerns[i % concerns.length] +
      '\n已登录用户打开收藏列表，检查跨收藏夹文章的总数。失败时保留原结果，重试后不重复展示。\n',
  ).join('\n')
  return (
    '# 阅读清单 · 我的收藏 📚\n\n## 公共意见\n' +
    common +
    '\n\n' +
    cases +
    '\n' +
    people
      .map((person) => '## ' + person.name + '\n' + checkpoint(person, 0) + '\n' + marker(person) + '\n')
      .join('\n')
  )
}
function note(person, step) {
  return (
    '- [' +
    person.index +
    '/' +
    step +
    '] ' +
    person.name +
    '核对「' +
    concerns[(step + person.index) % concerns.length] +
    '」🔍'
  )
}
function edit(person, step, shared) {
  const c = person.editor
  const text = c.state.doc.toString()
  const offset = text.indexOf(shared ? common : marker(person))
  assert(offset > 0)
  c.state = c.state.update({ changes: { from: offset, insert: note(person, step) + '\n' } }).state
  // A second, disjoint replacement in the same batch must be applied against
  // the result of the first change. The number grows from one to two digits.
  const prior = checkpoint(person, step - 1)
  const from = c.state.doc.toString().indexOf(prior)
  assert(from > 0)
  c.state = c.state.update({
    changes: { from, to: from + prior.length, insert: checkpoint(person, step) },
  }).state
  assert.equal(c.batch().length, 2)
  person.caret = from + checkpoint(person, step).length
}

const now = () => performance.now()
const round = (n) => Math.round(n * 100) / 100
function distribution(samples) {
  const sorted = [...samples].sort((a, b) => a - b)
  const pct = (p) => round(sorted[Math.ceil(p * sorted.length) - 1])
  return { samples: sorted.length, p50: pct(0.5), p95: pct(0.95), p99: pct(0.99), max: pct(1) }
}

async function run() {
  // Registration is setup, not part of the live load. Leave the server's
  // independent password hashing concurrency limiter intact.
  const people = []
  for (let i = 0; i < users; i++) people.push(await register(i))
  assert.equal(new Set(people.map((p) => p.identity)).size, users)
  const owner = people[0]
  const base = makeDocument(people)
  const project = await owner.rpc('/projects', {
    title: '阅读清单 · 我的收藏',
    kind: 'app',
    document: base,
    design: {
      pages: [{ id: 'favorites', name: '我的收藏', device: 'app', width: 390, height: 844, elements: [] }],
    },
  })
  const path = '/projects/' + project.id
  const live = path + '/live'
  await people[1].rpc(live + '?client=' + people[1].client, undefined, 'GET', 404)
  await Promise.all(
    people.slice(1).map((p) => owner.rpc(path + '/members', { name: p.name, role: 'editor' })),
  )
  await Promise.all(
    people.map(async (p) => {
      const init = await p.rpc(live + '?client=' + p.client + '&active=1')
      assert.equal(init.revision, 0)
      assert.equal(init.document, base)
      p.editor = new LiveBuffer(p.identity + ':' + p.client, init.revision, init.document)
      p.caret = 0
    }),
  )
  const pullPath = (p) =>
    live +
    '?' +
    new URLSearchParams({
      client: p.client,
      since: String(p.editor.revision),
      active: '1',
      anchor: String(p.caret),
      head: String(p.caret),
    })
  async function presence() {
    const replies = await Promise.all(people.map((p) => p.rpc(pullPath(p))))
    for (const [i, r] of replies.entries()) {
      const expected = people
        .filter((p) => p !== people[i])
        .map((p) => p.name)
        .sort()
      assert.deepEqual(r.peers.map((p) => p.name).sort(), expected)
    }
  }
  await presence()
  const report = { users, serverRebase: options.rebase, roundsPerPhase: rounds, initialBytes: Buffer.byteLength(base) }
  let phaseStats
  function receive(p, reply) {
    // A snapshot replacement would mask broken delta handling. This run stays
    // within retention limits and must converge using only the ordered log.
    assert.equal(reply.document, undefined)
    const prior = p.editor.revision
    if (reply.updates.length) p.editor.receive(reply.updates)
    assert.equal(p.editor.revision, prior + reply.updates.length)
    assert(p.editor.revision <= reply.revision)
  }
  async function flush(p, step, shared, loseAck) {
    const started = now()
    edit(p, step, shared)
    for (let attempt = 0; p.editor.pending; attempt++) {
      assert(attempt < users * rounds + 20, 'client did not converge')
      if (attempt) {
        // Same 30 ms quick-retry interval as the UI for unconfirmed updates.
        await sleep(30)
        phaseStats.retries++
      }
      const { client, editor, caret } = p
      const packet = {
        client,
        active: true,
        since: editor.revision,
        anchor: caret,
        head: caret,
        updates: editor.batch(),
      }
      const sent = now()
      const reply = await p.rpc(options.rebase ? live + '?rebase=disjoint' : live, packet)
      phaseStats.posts.push(now() - sent)
      const own = reply.updates.some((x) => x.clientID === editor.client)
      if (!own) phaseStats.rebases++
      if (attempt === 0 && own && reply.updates[0].clientID !== editor.client) phaseStats.merged++
      if (own && loseAck) {
        // Simulate a lost response after a real commit. Restore the local
        // pending queue from serialized session state, then retry the old cursor.
        loseAck = false
        const recovered = JSON.parse(JSON.stringify(editor.recover(client)))
        p.editor = new LiveBuffer(editor.client, recovered.revision, recovered.base, recovered.updates)
        phaseStats.lost++
        continue
      }
      receive(p, reply)
    }
    phaseStats.toAck.push(now() - started)
  }
  async function pull(p) {
    let reply
    do {
      const sent = now()
      reply = await p.rpc(pullPath(p))
      phaseStats.reads.push(now() - sent)
      receive(p, reply)
    } while (p.editor.revision < reply.revision)
  }
  async function converge(step) {
    await Promise.all(people.map(pull))
    const text = owner.editor.state.doc.toString()
    for (const p of people) {
      assert(!p.editor.pending)
      assert.equal(p.editor.revision, users * step * 2)
      assert.ok(p.editor.state.doc.toString() === text, 'clients diverged after step ' + step)
    }
    return text
  }
  async function verify(step, text) {
    const cold = await owner.rpc(live + '?client=' + randomUUID())
    assert.equal(cold.revision, users * step * 2)
    assert.ok(cold.document === text, 'fresh snapshot and live clients disagree')
    const expectedCommon = []
    let expected = base
    for (const p of people) {
      expected = expected.replace(checkpoint(p, 0), checkpoint(p, step))
      const privateNotes = []
      for (let i = 1; i <= step; i++) {
        if (i > rounds || i % 3 === 0) expectedCommon.push(note(p, i))
        else privateNotes.push(note(p, i))
      }
      expected = expected.replace(marker(p), [...privateNotes, marker(p)].join('\n'))
    }
    // Only simultaneous insertions into the common paragraph can legitimately
    // arrive in different orders. Verify its exact multiset, including duplicates,
    // and compare the rest of the document byte-for-byte with an independent model.
    const start = text.indexOf('## 公共意见\n') + '## 公共意见\n'.length
    const end = text.indexOf(common)
    const actual = text.slice(start, end).split('\n')
    assert.equal(actual.pop(), '')
    assert.deepEqual(actual.sort(), expectedCommon.sort())
    assert.ok(
      text.slice(0, start) + text.slice(end) === expected,
      'unexpected change outside the shared paragraph',
    )
  }
  for (const shared of [false, true]) {
    phaseStats = { posts: [], reads: [], toAck: [], barriers: [], merged: 0, rebases: 0, lost: 0, retries: 0 }
    const started = now()
    let text
    if (!shared) {
      // Independent loops, typing at distinct cadences. One in three batches
      // touches a common paragraph, while the rest target private sections.
      await Promise.all(
        people.map(async (p) => {
          for (let step = 1; step <= rounds; step++) {
            await sleep(70 + ((p.index * 31 + step * 17) % 101))
            await pull(p)
            await flush(p, step, step % 3 === 0, false)
          }
        }),
      )
      text = await converge(rounds)
    } else {
      // Deliberate contention. Everyone starts from the same cursor, targets
      // exactly the same UTF-16 position, and must see all peers before advancing.
      for (let i = 1; i <= rounds; i++) {
        const batchStart = now()
        await Promise.all(people.map((p) => flush(p, rounds + i, true, i % 4 === 1 && p.index === i % users)))
        text = await converge(rounds + i)
        phaseStats.barriers.push(now() - batchStart)
      }
      // With opt-in, each disjoint batch should commit on its first POST,
      // even when all participants insert at the same UTF-16 offset.
      if (options.rebase) {
        assert.equal(phaseStats.merged, rounds * (users - 1))
        assert.equal(phaseStats.retries, phaseStats.lost)
      } else assert(phaseStats.rebases >= rounds * (users - 1))
      assert.equal(phaseStats.lost, Math.ceil(rounds / 4))
    }
    const seconds = (now() - started) / 1000
    await verify(shared ? rounds * 2 : rounds, text)
    assert.equal(phaseStats.toAck.length, users * rounds)
    report[shared ? 'samePosition' : 'staggered'] = {
      elapsedMs: round(seconds * 1000),
      batchesPerSecond: round((users * rounds) / seconds),
      postMs: distribution(phaseStats.posts),
      pullMs: distribution(phaseStats.reads),
      localToAckMs: distribution(phaseStats.toAck),
      ...(shared ? { allPeersMs: distribution(phaseStats.barriers) } : {}),
      retries: phaseStats.retries,
      rebases: phaseStats.rebases,
      serverMerges: phaseStats.merged,
      droppedAcknowledgements: phaseStats.lost,
    }
  }
  const revision = owner.editor.revision
  const document = owner.editor.state.doc.toString()
  const checkpointBody = {
    baseVersion: 1,
    title: project.title,
    document,
    design: project.design,
    summary: '并发协作验收',
  }
  assert.equal((await owner.rpc(path)).document, base)
  await owner.rpc(path + '/status', { baseVersion: 1, status: 'review' }, 'POST', 409)
  await owner.rpc(path, { ...checkpointBody, liveRevision: revision - 1 }, 'PUT', 409)
  const saved = await people.at(-1).rpc(path, { ...checkpointBody, liveRevision: revision }, 'PUT')
  assert.equal(saved.version, 2)
  assert.ok(saved.document === document)
  await Promise.all(
    people.map(async (p) => {
      assert.ok((await p.rpc(path + '/versions/2')).document === document)
    }),
  )
  assert.equal((await owner.rpc(path + '/versions/1')).document, base)
  await owner.rpc(path + '/members', { name: people[1].name, role: 'viewer' })
  await people[1].rpc(pullPath(people[1]), undefined, 'GET', 403)
  return {
    ...report,
    convergedRevision: revision,
    finalBytes: Buffer.byteLength(document),
    savedVersion: saved.version,
  }
}
try {
  await ready()
  console.log(JSON.stringify(await run(), null, 2))
} finally {
  await shutdown()
}
