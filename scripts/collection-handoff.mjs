// Node 24. This fictional reading-list example runs against a fresh local
// Forma process. No reading service, external accounts or model are needed.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { once } from 'node:events'
import { access, chmod, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { parseArgs } from 'node:util'
import { exportData } from '../web/src/revisions.ts'

const { values: flags } = parseArgs({
  options: {
    demo: { type: 'boolean' },
    keep: { type: 'boolean' },
    export: { type: 'boolean' },
    binary: { type: 'string' },
  },
})
if (flags.demo && (flags.keep || flags.export || !process.stdin.isTTY || !process.stdout.isTTY))
  throw Error('请在本机交互式终端单独使用 --demo')
const root = resolve(import.meta.dirname, '..')
const executable = flags.binary ? resolve(flags.binary) : join(root, 'bin', 'forma')
const fixture = join(root, 'docs', 'examples', 'favorites.json')
const projectTitle = '阅读清单 · 我的收藏'
const article = '山间湖水为什么会变色'
const overview = `# 阅读清单 · 我的收藏

读者想从一个入口找回收藏的文章。即使同一篇文章放进了多个收藏夹，在「我的收藏」里也只出现一次。

## [我的收藏](#page/favorites)

- 汇总当前读者的收藏夹。同一篇文章只计一次，标题相同的不同文章分别保留。
- 最近收藏的文章排在前面。同一篇文章再次加入其他收藏夹后，按最近一次收藏时间排序。
- 总数与翻页都以去重后的文章为准。本例有 4 条收藏记录，对应 3 篇文章。
- 没有收藏时显示「还没有收藏的文章」。加载下一页失败时保留已显示的文章，允许读者重试。

## [文章详情](#page/detail)

点开第一篇文章，查看标题、作者、摘要和所在收藏夹。这篇文章同时保存在「稍后阅读」和「自然观察」中。
`
const firstDraft =
  overview +
  `
## 收藏操作

点击「移出本夹」后返回列表。文章同时属于多个收藏夹时，需要评审确认移除范围。
`
const specification =
  overview +
  `
## [取消确认](#page/confirm)

在详情页点击「取消收藏」，先显示确认面板。面板列出文章标题和受影响的两个收藏夹，明确提醒「将从所有收藏夹中移除」。

- 选择「保留收藏」返回详情页，两个收藏夹都保持原样。
- 选择「从全部收藏夹移除」后，等待操作完成。期间禁用重复点击。仅移除这篇文章的收藏记录，文章和收藏夹本身都保留。

## [取消成功](#page/removed)

- 操作成功后回到列表，显示「已从所有收藏夹移除」。总数从 3 篇变为 2 篇。若取消的是最后一篇，显示空列表提示。
- 若结果暂时无法确认，保留原列表。重新核对收藏状态后，再显示成功提示或提供重试入口。

## 交付验收

| 操作 | 可验证结果 |
| --- | --- |
| 同一篇文章加入两个收藏夹 | 总数只计一次，前后翻页也不会重复出现 |
| 确认时选择保留 | 两个收藏夹均保留该篇，总数仍为 3 |
| 确认从全部收藏夹移除 | 两个收藏夹均不再包含该篇，总数变为 2 |
| 连续点击确认或在断网后重试 | 总数只减少一次，结果未确认前不提示成功 |

本例使用虚构的文章、作者和统计数据。原型演示首篇文章的查看、保留和取消路径。「重新演示」会恢复示例列表。分页、空列表与失败恢复是交付验收要求，未在演示中模拟。
`

const white = '#ffffff',
  ink = '#172337',
  muted = '#606e82',
  blue = '#0561cc',
  tint = '#edf5ff',
  red = '#bf2740'
const frame = { device: 'app', width: 390, height: 844 }
const page = (id, name, elements) => ({ id, name, ...frame, elements })
const layer = (id, type, x, y, w, h, props = {}) => ({ id, type, x, y, w, h, ...props })
const text = (id, value, x, y, w, h, size = 16, weight = 450, color = ink, align = 'left') =>
  layer(id, 'text', x, y, w, h, { text: value, size, weight, color, align })
const rect = (id, x, y, w, h, bg, radius = 0) => layer(id, 'rect', x, y, w, h, { bg, radius })
const photo = (id, file, x, y, w, h, radius = 0, shade = false) =>
  layer(id, 'image', x, y, w, h, { src: '/images/' + file + '.webp', radius, shade, text: '文章配图' })
const glyph = (id, icon, x, y, w, size, color = blue, bg = '#ffffff00', link) =>
  layer(id, 'icon', x, y, w, w, {
    icon,
    size,
    color,
    bg,
    radius: Math.floor(w / 2),
    ...(link ? { link } : {}),
  })
const button = (id, value, x, y, w, h, bg, color, link) =>
  layer(id, 'button', x, y, w, h, { text: value, bg, color, link, radius: 17, size: 17, weight: 620 })
const tag = (id, label, x, y, w, bg = tint, color = blue) => [
  rect(id + '-chip', x, y, w, 30, bg, 10),
  text(id, label, x, y, w, 30, 14, 550, color, 'center'),
]
const extraArticles = [
  ['coast', '沿海小城的步行地图', '周禾', '稍后阅读'],
  ['kyoto', '老街巷里的四季', '许枫', '稍后阅读'],
]
function secondaryList(top) {
  return extraArticles.flatMap(([id, title, authors, folder], i) => {
    const y = top + 137 * i
    return [
      photo(id + '-cover', id, 22, y, 98, 111, 14),
      text(id + '-title', title, 136, y, 228, 52, 18, 650),
      text(id + '-author', authors, 136, y + 55, 216, 24, 15, 450, muted),
      text(id + '-folder', folder, 136, y + 83, 215, 24, 14, 450, muted),
      ...(i === 0 ? [rect('separator', 136, y + 123, 232, 1, '#e4e9f1')] : []),
    ]
  })
}
function listHeader(count) {
  return [
    text('title', '我的收藏', 22, 65, 250, 55, 34, 740),
    ...tag('count', count + ' 篇', 305, 78, 62),
    text('order', '全部收藏夹，按收藏时间排序', 23, 122, 334, 28, 16, 450, muted),
  ]
}
const favorites = page('favorites', '我的收藏', [
  ...listHeader(3),
  photo('hero', 'alps', 21, 175, 348, 238, 23, true),
  rect('hero-shade', 21, 175, 348, 238, '#041c3915', 23),
  ...tag('category', '最近收藏', 38, 192, 84, '#ffffffee', ink),
  text('paper-title', article, 39, 313, 316, 42, 24, 680, white),
  text('authors', '闻溪　林初', 40, 356, 160, 28, 16, 480, white),
  glyph('go', 'ArrowUpRight', 310, 346, 39, 21, ink, white),
  layer('open', 'hotspot', 21, 175, 348, 238, { text: '打开文章详情', link: 'detail' }),
  ...secondaryList(443),
  rect('bottom-rule', 24, 726, 342, 1, '#ebeff4'),
  glyph('done', 'Check', 107, 757, 23, 16, muted),
  text('end', '已显示全部 3 篇文章', 133, 754, 198, 28, 15, 450, muted),
])
function paperTop(interactive) {
  return [
    photo('cover', 'alps', 0, 0, 390, 308, 0),
    rect('cover-tone', 0, 0, 390, 308, '#061d331f'),
    glyph('back', 'ChevronLeft', 20, 57, 46, 25, ink, '#fffffff2', interactive ? 'favorites' : undefined),
    rect('saved-bg', 260, 62, 109, 36, '#fffffff2', 18),
    glyph('bookmark', 'Bookmark', 273, 68, 23, 18, blue),
    text('saved', '已收藏', 299, 65, 64, 29, 15, 600, blue),
    rect('paper', 0, 272, 390, 560, white, 30),
    text('paper-title', article, 23, 297, 347, 48, 26, 720),
    text('authors', '闻溪　林初', 24, 353, 320, 28, 17, 470, muted),
    rect('line', 24, 397, 342, 1, '#e5eaf0'),
    text('abstract-label', '摘要', 24, 417, 342, 32, 20, 680),
    text(
      'abstract',
      '同一片山湖，晴天映出深蓝，雨后又泛起浅绿。沿着湖边走一圈，看看光线和水中的细小颗粒怎样改变眼前的颜色。',
      24,
      456,
      342,
      91,
      17,
      420,
      '#3b4a5e',
    ),
  ]
}
const detail = page('detail', '文章详情', [
  ...paperTop(true),
  text('folders', '所在收藏夹', 24, 573, 340, 34, 20, 680),
  ...tag('default', '稍后阅读', 24, 622, 103),
  ...tag('lake', '自然观察', 137, 622, 93, '#e6f6f2', '#14705f'),
  rect('footer-line', 24, 694, 342, 1, '#e5eaf0'),
  button('remove', '移出本夹', 22, 750, 346, 56, '#fff0f2', red, 'favorites'),
])
const confirmRemoval = page('confirm', '取消确认', [
  ...paperTop(false),
  rect('veil', 0, 0, 390, 844, '#0a173278'),
  rect('sheet', 0, 384, 390, 460, white, 32),
  rect('floor', 0, 779, 390, 65, white),
  rect('handle', 173, 397, 44, 5, '#d9dee6', 3),
  glyph('warn', 'Bookmark', 166, 422, 58, 28, red, '#ffedf0'),
  text('question', '确认取消收藏？', 22, 493, 346, 43, 25, 700, ink, 'center'),
  text('subject', '《' + article + '》', 20, 547, 350, 30, 17, 550, ink, 'center'),
  text(
    'scope',
    '将从所有收藏夹中移除，包括\n「稍后阅读」和「自然观察」。',
    20,
    584,
    350,
    58,
    17,
    450,
    muted,
    'center',
  ),
  button('confirm-remove', '从全部收藏夹移除', 22, 676, 346, 56, red, white, 'removed'),
  button('keep', '保留收藏', 22, 746, 346, 56, '#f0f3f8', ink, 'detail'),
])
const removed = page('removed', '取消成功', [
  ...listHeader(2),
  rect('notice', 22, 174, 346, 76, '#e6f7f0', 17),
  glyph('done', 'Check', 39, 195, 34, 20, white, '#14745a'),
  text('success', '已从所有收藏夹移除', 87, 184, 269, 30, 17, 650, '#145a44'),
  text('remaining', '还剩 2 篇文章', 87, 215, 260, 22, 14, 450, '#266d58'),
  ...secondaryList(284),
  text('end', '已显示全部 2 篇文章', 21, 570, 348, 29, 15, 450, muted, 'center'),
  button('replay', '重新演示', 22, 750, 346, 56, tint, blue, 'favorites'),
])
const createPage = ({ id, ...set }) => ({ op: 'create_page', pageId: id, set })
const draftBatch = {
  baseVersion: 1,
  summary: '补齐跨夹去重列表与文章详情，提交取消流程评审',
  document: firstDraft,
  operations: [
    { op: 'update_page', pageId: 'favorites', set: { name: favorites.name } },
    ...favorites.elements.map(({ id, ...set }) => ({
      op: 'create_layer',
      pageId: 'favorites',
      layerId: id,
      set,
    })),
    createPage(detail),
  ],
}
const patchBatch = {
  baseVersion: 2,
  summary: '明确取消影响全部收藏夹，补充确认、保留和成功分支',
  document: specification,
  operations: [
    { op: 'update_layer', pageId: 'detail', layerId: 'remove', set: { text: '取消收藏' } },
    { op: 'set_link', pageId: 'detail', layerId: 'remove', target: 'confirm' },
    {
      op: 'create_layer',
      pageId: 'detail',
      layerId: 'scope-note',
      set: {
        type: 'text',
        x: 20,
        y: 707,
        w: 350,
        h: 28,
        size: 15,
        weight: 470,
        color: muted,
        align: 'center',
        text: '取消后会从全部收藏夹中移除',
      },
    },
    createPage(confirmRemoval),
    createPage(removed),
  ],
}

async function loopback() {
  const probe = createServer()
  probe.listen(0, '127.0.0.1')
  await once(probe, 'listening')
  const address = '127.0.0.1:' + probe.address().port
  probe.close()
  await once(probe, 'close')
  return address
}
await access(executable)
const address = await loopback()
// localhost isolates the interactive walkthrough's cookies from the default
// 127.0.0.1 workspace, even though cookies are shared between ports.
const origin = 'http://' + (flags.demo ? address.replace('127.0.0.1', 'localhost') : address)
const folder = await mkdtemp(join(tmpdir(), 'forma-handoff-'))
await chmod(folder, 0o700)
const code = randomBytes(20).toString('hex')
const credentials = {}
const server = spawn(executable, [], {
  detached: !!flags.keep,
  stdio: 'ignore',
  env: {
    ...process.env,
    FORMA_ADDR: address,
    FORMA_ORIGIN: origin,
    FORMA_DB: join(folder, 'scenario.sqlite'),
    FORMA_REGISTRATION_CODE: code,
  },
})
const closed = once(server, 'close')
let retained = false
let stopping
function cleanup() {
  if (retained) return
  return (stopping ??= (async () => {
    if (server.exitCode === null && server.signalCode === null) server.kill('SIGTERM')
    await closed.catch(() => {})
    await rm(folder, { recursive: true, force: true })
  })())
}
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
  process.once(signal, async () => {
    await cleanup()
    process.exit(1)
  })
}
async function ready() {
  await once(server, 'spawn')
  for (let i = 0; i < 120; i++) {
    if (server.exitCode !== null)
      throw Error('Local Forma stopped before becoming ready. Check the executable and web build.')
    try {
      const response = await fetch(origin + '/healthz', { signal: AbortSignal.timeout(900) })
      if (response.ok && (await response.text()).trim() === 'ok') return
    } catch {}
    await sleep(60)
  }
  throw Error('Local Forma did not become ready.')
}
async function request(path, body, session, method = body === undefined ? 'GET' : 'POST', status = 200) {
  const res = await fetch(origin + '/api' + path, {
    method,
    redirect: 'error',
    headers: { Origin: origin, 'Content-Type': 'application/json', ...(session ? { Cookie: session } : {}) },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(12000),
  })
  const data = await res.json()
  assert.equal(
    res.status,
    status,
    method +
      ' ' +
      path.replace(/shared\/.+/, 'shared/***') +
      ' failed: ' +
      (data.error ?? 'unexpected status'),
  )
  return { data, cookie: res.headers.get('set-cookie')?.split(';')[0] }
}
async function register(role, name) {
  const password = randomBytes(18).toString('base64url')
  const { cookie, data } = await request('/register', { code, name, password })
  assert(cookie)
  credentials[role] = { name, password }
  return {
    id: data.id,
    name,
    call: async (path, body, method, status) => (await request(path, body, cookie, method, status)).data,
  }
}

async function connect(user, project, scope) {
  const { token } = await user.call(project + '/tokens', { scope, name: '收藏交付验收', days: 1 })
  let protocol = '2025-11-25',
    seq = 0
  async function rpc(method, params, notify = false) {
    const id = notify ? undefined : ++seq
    const res = await fetch(origin + '/mcp', {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(12000),
      headers: {
        Authorization: 'Bearer ' + token,
        Origin: origin,
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        'MCP-Protocol-Version': protocol,
      },
      body: JSON.stringify({ jsonrpc: '2.0', id, method, params }),
    })
    if (notify) {
      assert.equal(res.status, 202)
      return
    }
    assert.equal(res.status, 200, method + ' HTTP ' + res.status)
    const packet = await res.json()
    assert.equal(packet.id, id)
    if (packet.error) throw Error(method + ' ' + packet.error.message)
    return packet.result
  }
  const init = await rpc('initialize', {
    protocolVersion: protocol,
    clientInfo: { name: 'forma-collection-handoff', version: '1.0' },
    capabilities: {},
  })
  protocol = init.protocolVersion
  await rpc('notifications/initialized', {}, true)
  if (init.capabilities.resources) await rpc('resources/list', {})
  const tools = (await rpc('tools/list', {})).tools.map((t) => t.name)
  assert.equal(tools.includes('apply_design'), scope === 'edit')
  assert(tools.includes('add_comment'))
  assert(!tools.includes('approve_project'))
  return async (name, args = {}) => {
    const result = await rpc('tools/call', { name, arguments: args })
    if (result.isError) throw Error(name + ' ' + result.content[0].text)
    return result.structuredContent ?? JSON.parse(result.content[0].text)
  }
}

async function handoff() {
  const [owner, design, dev, qa] = await Promise.all([
    register('owner', '产品主理人'),
    register('design', '交互设计师'),
    register('dev', '移动端研发'),
    register('qa', '测试工程师'),
  ])
  const members = { design, dev, qa }
  const initial = await owner.call('/projects', {
    title: projectTitle,
    kind: 'app',
    document: '# 阅读清单 · 我的收藏\n\n让读者在一个列表中找回收藏的文章。',
    design: { pages: [page('favorites', '首页', [])] },
  })
  const p = '/projects/' + initial.id
  await dev.call(p, undefined, 'GET', 404)
  await qa.call(p + '/reviews', undefined, 'GET', 404)
  for (const [user, role] of [
    [design, 'editor'],
    [dev, 'commenter'],
    [qa, 'viewer'],
  ]) {
    await owner.call(p + '/members', { name: user.name, role })
  }
  await qa.call(p + '/threads', {}, 'POST', 403)
  await dev.call(p + '/tokens', { scope: 'edit', name: '超出权限', days: 1 }, 'POST', 403)
  const productAI = await connect(owner, p, 'edit')
  const developerAI = await connect(dev, p, 'comment')
  await productAI('design_schema')
  await productAI('inspect_design')
  const status = (baseVersion, status, want = 200) =>
    owner.call(p + '/status', { baseVersion, status }, 'POST', want)
  async function apply(batch) {
    const before = await productAI('read_project')
    assert.equal(before.version, batch.baseVersion)
    const preview = await productAI('apply_design', { ...batch, dryRun: true })
    assert.equal(preview.dryRun, true)
    assert.equal(preview.proposedVersion, batch.baseVersion + 1)
    assert.equal(preview.inspection.issueCount, 0, JSON.stringify(preview.inspection.issues))
    assert.deepEqual(await productAI('read_project'), before)
    assert.equal((await owner.call(p + '/versions')).length, batch.baseVersion)
    const result = await productAI('apply_design', { ...batch, dryRun: false })
    assert.equal(result.version, batch.baseVersion + 1)
    assert.equal(result.status, 'draft')
    const lint = await developerAI('inspect_design')
    assert.equal(lint.issueCount, 0)
    assert.equal(lint.pageCount, result.version === 2 ? 2 : 4)
    console.log(
      'v' + result.version,
      'MCP preview preserved current content; committed',
      lint.pageCount,
      'pages,',
      lint.layerCount,
      'layers, 0 structural issues.',
    )
  }
  await apply(draftBatch)
  const second = await developerAI('read_project')
  assert.equal(second.document, firstDraft)
  const cta = (await developerAI('inspect_design', { pageId: 'detail', layerId: 'remove' })).layer
  assert.equal(cta.text, '移出本夹')
  const assignments = {}
  for (const [role, person] of Object.entries(members)) {
    const { id } = await owner.call(p + '/reviews', { baseVersion: 2, role, userId: person.id })
    assignments[role] = id
  }
  await status(2, 'review')
  for (const [role, person] of Object.entries(members)) {
    const [task] = await person.call('/reviews/inbox')
    assert.equal(task.id, assignments[role])
    assert.equal(task.version, 2)
  }
  const decide = (actor, id, baseVersion, decision, reason, want = 200) =>
    actor.call(p + '/reviews/' + id + '/decision', { baseVersion, decision, reason }, 'POST', want)
  await decide(qa, assignments.dev, 2, 'accepted', '不能替他人评审', 403)
  await decide(design, assignments.design, 2, 'accepted', '已核对列表层级和入口位置。')
  await decide(qa, assignments.qa, 2, 'accepted', '已核对三个条目跨夹去重的展示。')
  const concern =
    '读者从全部收藏进入详情时，「本夹」指哪个收藏夹？请说明会从哪些收藏夹移除，并让读者确认或保留。'
  const anchor = {
    type: 'page',
    pageId: 'detail',
    x: (cta.x + cta.w / 2) / 390,
    y: (cta.y + cta.h / 2) / 844,
  }
  await developerAI('add_comment', { baseVersion: 2, anchor, body: concern })
  const [discussion] = (await productAI('list_threads', { openOnly: true })).threads
  assert.equal(discussion.version, 2)
  assert.deepEqual(discussion.anchor, anchor)
  assert(discussion.messages[0].ai)
  await decide(dev, assignments.dev, 2, 'changes', concern)
  assert.equal((await owner.call('/reviews/inbox'))[0].state, 'changes')
  await status(2, 'approved', 409)
  const oldLink = (await owner.call(p + '/shares', { baseVersion: 2, days: 1 })).token
  console.log('v2 engineering review caught ambiguous scope; confirmation blocked.')

  await apply(patchBatch)
  const board = await owner.call(p + '/reviews')
  assert.equal(board.version, 3)
  assert.equal(board.tasks.length, 3)
  assert(board.tasks.every((t) => t.state === 'pending' && t.id !== assignments[t.role]))
  assert(board.history.some((h) => h.version === 2 && h.reason === concern))
  const detailCheck = (await developerAI('inspect_design', { pageId: 'detail', layerId: 'remove' })).layer
  assert.equal(detailCheck.text, '取消收藏')
  assert.equal(detailCheck.link, 'confirm')
  assert.equal(
    (await developerAI('inspect_design', { version: 2, pageId: 'detail', layerId: 'remove' })).layer.text,
    '移出本夹',
  )
  await productAI('reply_comment', {
    threadId: discussion.id,
    body: 'v3 已改为「取消收藏」。确认页列出两个收藏夹，选择保留不会改变列表，确认移除后总数从 3 篇变为 2 篇。',
  })
  await status(3, 'review')
  await owner.call(p + '/threads/' + discussion.id + '/resolve', { resolved: true })
  const gate = await status(3, 'approved', 409)
  assert.match(gate.error, /评审/)
  const comments = {
    qa: '已核对保留、确认移除、重复点击和失败恢复的验收条件。',
    design: '确认面板列出两个收藏夹，主操作文字已明确影响范围。',
    dev: '已核对详情页和确认页，移除范围与总数变化一致。',
  }
  for (const [role, person] of Object.entries(members)) {
    await decide(person, assignments[role], 3, 'accepted', '过期任务', 409)
    const [fresh] = await person.call('/reviews/inbox')
    assert.equal(fresh.version, 3)
    assert.equal(fresh.role, role)
    await decide(person, fresh.id, 3, 'accepted', comments[role])
    assert.equal((await person.call('/reviews/inbox')).length, 0)
  }
  await status(3, 'approved')
  const final = await developerAI('read_version', { version: 3 })
  assert.equal(final.status, 'approved')
  assert.equal(final.document, specification)
  assert.equal(final.design.pages.length, 4)
  assert.equal((await developerAI('list_threads', { openOnly: true })).threads.length, 0)
  assert.equal((await developerAI('list_versions')).versions[0].ai, true)
  const newLink = (await owner.call(p + '/shares', { baseVersion: 3, days: 1 })).token
  const shared = async (token) => (await request('/shared/' + token)).data
  const archived = await shared(oldLink)
  assert.equal(archived.version, 2)
  assert.equal(archived.status, 'review')
  assert.equal(archived.design.pages.length, 2)
  const external = await shared(newLink)
  assert.equal(external.status, 'approved')
  assert.equal(external.version, 3)
  assert.equal(external.role, 'viewer')
  assert.equal(external.author, '')
  assert.deepEqual(external.design, final.design)
  for (const key of ['threads', 'reviews', 'tokens', 'members', 'history', 'events'])
    assert(!(key in external))
  for (const suffix of ['', '/members', '/reviews', '/threads'])
    await request(p + suffix, undefined, undefined, 'GET', 401)
  const links = await owner.call(p + '/shares')
  assert.equal(links.length, 2)
  for (const [version, token] of [
    [2, oldLink],
    [3, newLink],
  ]) {
    const link = links.find((l) => l.version === version)
    await owner.call(p + '/shares/' + link.id, undefined, 'DELETE')
    await request('/shared/' + token, undefined, undefined, 'GET', 404)
    if (version === 2) assert.equal((await shared(newLink)).version, 3)
  }
  // Revoke both temporary client capabilities, including in --keep mode.
  for (const account of [owner, dev])
    for (const entry of await account.call(p + '/tokens')) {
      await account.call(p + '/tokens/' + entry.id, undefined, 'DELETE')
    }
  const deliverable = exportData(final, false)
  assert.deepEqual(Object.keys(deliverable).sort(), [
    'design',
    'document',
    'format',
    'kind',
    'status',
    'title',
    'version',
  ])
  assert.equal(deliverable.format, 'forma/1')
  if (flags.export) {
    await mkdir(dirname(fixture), { recursive: true })
    await writeFile(fixture, JSON.stringify(deliverable, null, 2) + '\n')
  } else assert.deepEqual(deliverable, JSON.parse(await readFile(fixture, 'utf8')))
  console.log(
    'v3 previous votes invalidated; 3 named members reapproved; owner confirmed. MCP snapshot and both link revocations verified.',
  )
  return initial.id
}

try {
  await ready()
  const projectId = await handoff()
  if (flags.demo) {
    const url = origin + '/#project/' + projectId
    console.log('\n四人协作演练已就绪，独立数据库仅在本次演练期间保留。')
    console.log('\n' + url + '\n')
    for (const { name, password } of Object.values(credentials)) console.log(name + '    ' + password)
    console.log('\n以上是一次性演练账号和密码。请勿使用正式数据。')
    console.log('用普通窗口和隐私窗口分别登录产品与设计账号。切到需求文档，同时编辑。')
    console.log('在交付页可回看 v2 的修改意见和 v3 的三方通过记录。')
    console.log('\n保留本窗口，按回车结束演练并清理临时数据。')
    if (process.platform === 'darwin' && process.env.FORMA_DEMO_NO_OPEN !== '1') {
      const browser = spawn('/usr/bin/open', [url], { stdio: 'ignore' })
      browser.on('error', () => console.log('请手动打开上方演练地址。'))
    }
    await Promise.race([once(process.stdin, 'data'), once(process.stdin, 'end'), closed])
    process.stdin.pause()
  }
  if (flags.keep) {
    const file = join(folder, 'access.json')
    await writeFile(
      file,
      JSON.stringify(
        { pid: server.pid, url: origin + '/#project/' + projectId, origin, projectId, accounts: credentials },
        null,
        2,
      ) + '\n',
      { flag: 'wx', mode: 0o600 },
    )
    retained = true
    server.unref()
    console.log('Private local handoff file:', file)
  }
} finally {
  await cleanup()
}
