// node scripts/verify-upgrade.mjs /path/to/previous/forma
// Never open the team's existing data. All accounts, links and DBs are temporary.
import { strict as assert } from 'node:assert'
import { spawn } from 'node:child_process'
import { randomBytes, randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { access, mkdtemp, rm } from 'node:fs/promises'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { makePrototype } from '../web/src/protoData.ts'

if (!process.argv[2]) throw Error('请指定要验证的旧版 Forma 可执行文件')
const old = resolve(process.argv[2]),
  next = resolve('bin/forma')
await Promise.all([access(old), access(next)])
const dir = await mkdtemp(join(tmpdir(), 'forma-upgrade-'))
const code = randomBytes(24).toString('hex')
const db = join(dir, 'migration.db')
const probe = createServer()
probe.listen(0, '127.0.0.1')
await once(probe, 'listening')
const addr = '127.0.0.1:' + probe.address().port
const origin = 'http://' + addr
probe.close()
await once(probe, 'close')

async function run(bin, work) {
  const proc = spawn(bin, [], {
    cwd: dir,
    env: {
      ...process.env,
      FORMA_ADDR: addr,
      FORMA_ORIGIN: origin,
      FORMA_REGISTRATION_CODE: code,
      FORMA_DB: db,
    },
    stdio: 'inherit',
  })
  const exit = once(proc, 'exit')
  try {
    for (let n = 0; n < 80; n++) {
      if (proc.exitCode !== null) throw Error('无法启动验证程序')
      if ((await fetch(origin + '/healthz').catch(() => null))?.ok) break
      await sleep(75)
    }
    await work()
  } finally {
    if (proc.exitCode === null) proc.kill('SIGTERM')
    await exit
  }
}
function client() {
  let cookie = ''
  return async (path, body, method = body ? 'POST' : 'GET', expect = 200) => {
    const res = await fetch(origin + '/api' + path, {
      method,
      headers: { Cookie: cookie, Origin: origin, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(8000),
    })
    assert.equal(res.status, expect)
    cookie = res.headers.get('set-cookie')?.split(';')[0] || cookie
    return res.json()
  }
}
const owner = client(),
  reviewer = client(),
  anon = client()
let path, link, before
try {
  await run(old, async () => {
    const register = (actor, name) =>
      actor('/register', { name, password: randomBytes(24).toString('hex'), code })
    const member = await register(reviewer, '升级评审员')
    await register(owner, '升级负责人')
    const document = '# 迁移前\n\n验证收藏夹中的 emoji 📚'
    before = await owner('/projects', {
      title: '迁移演练',
      kind: 'app',
      document,
      design: makePrototype('app'),
    })
    path = '/projects/' + before.id
    await owner(path + '/members', { name: member.name, role: 'commenter' })
    await reviewer(path + '/threads', {
      anchor: { type: 'document', quote: '收藏夹' },
      body: '明确取消影响范围',
      baseVersion: 1,
    })
    link = '/shared/' + (await owner(path + '/shares', { baseVersion: 1, days: 1 })).token
  })
  await run(next, async () => {
    assert.deepEqual(await owner(path), before)
    assert.equal((await reviewer(path)).role, 'commenter')
    assert.equal((await owner(path + '/threads'))[0].messages[0].body, '明确取消影响范围')
    assert.equal((await anon(link)).document, before.document)
    const sync = path + '/live?since=-1&client=' + randomUUID() + '&active=1&anchor=-1&head=-1'
    const initial = await owner(sync)
    assert.equal(initial.document, before.document)
    await reviewer(sync, undefined, 'GET', 403)
    const saved = await owner(
      path,
      {
        baseVersion: 1,
        title: before.title,
        design: before.design,
        document: before.document + '\n\n## 迁移后',
      },
      'PUT',
    )
    assert.equal(saved.version, 2)
    assert.equal((await owner(sync)).document, saved.document)
    assert.equal((await anon(link)).document, before.document)
  })
  console.log(
    'Migration passed: original sessions, ACL, discussion, document, prototype and pinned share intact. New collaboration and v2 save confirmed.',
  )
} finally {
  await rm(dir, { recursive: true, force: true })
}
