import test from 'node:test'
import assert from 'node:assert/strict'
import { invitationDesign, invitationDoc, invitationSample, invitationThreads } from './invitation.ts'
import { activate, createPlayback, present, visible } from './behavior.ts'
import { bound, devices, kinds } from './protoData.ts'

test('invitation wireframes use independent, editable and in-bounds app layers', () => {
  const { pages } = invitationDesign()
  assert.equal(pages.length, 3)
  for (const page of pages) {
    assert.equal(page.device, 'app')
    assert.deepEqual([page.width, page.height], devices.app.slice(1))
    assert.equal(new Set(page.elements.map((layer) => layer.id)).size, page.elements.length)
    for (const layer of page.elements) {
      assert.ok(Object.hasOwn(kinds, layer.type))
      assert.notEqual(layer.type, 'image')
      assert.notEqual(layer.type, 'input')
      assert.ok(!layer.size || layer.size >= 14)
      assert.deepEqual(bound(layer, page), layer)
    }
  }
  pages[0].elements[0].bg = '#000000'
  assert.notEqual(invitationDesign().pages[0].elements[0].bg, '#000000')
})

test('the prototype and requirements follow the same round trip, with back navigation', () => {
  const { pages } = invitationDesign()
  const links = Array.from(invitationDoc.matchAll(/\[([^\]]+)\]\(#page\/([\w-]+)\)/g), (m) => [m[1], m[2]])
  assert.deepEqual(
    links,
    pages.map((p) => [p.name, p.id]),
  )
  for (const [i, page] of pages.entries()) {
    const actions = page.elements.filter((e) => e.link)
    assert.equal(actions.find((e) => e.id === 'action').link, pages[(i + 1) % pages.length].id)
    assert.equal(actions.find((e) => e.id === 'back')?.link, pages[i - 1]?.id)
    for (const e of actions) {
      assert.ok(e.w >= 44 && e.h >= 44)
      assert.ok(pages.some((p) => p.id === e.link && p.id !== page.id))
    }
  }
})

test('each permission is a single full-row control and preview follows the committed role across back navigation', () => {
  const design = invitationDesign()
  const [members, invite, preview] = design.pages
  const layer = (page, id) => page.elements.find((l) => l.id === id)
  const options = invite.elements.filter((l) => l.behavior?.kind === 'option')
  const submit = layer(invite, 'action')
  const role = layer(preview, 'role')
  let state = createPlayback(design)
  const click = (l) => {
    const result = activate(state, l)
    assert.equal(result.allowed, true)
    state = result.playback
  }
  const selected = () => options.filter((l) => present(state, l).pressed).map((l) => l.behavior.value)
  assert.equal(options.length, 3)
  click(layer(members, 'action'))
  assert.deepEqual(selected(), ['viewer'])
  for (const [i, value] of ['viewer', 'commenter', 'editor'].entries()) {
    const option = options[i]
    const title = layer(invite, 'permission-title' + i)
    const note = layer(invite, 'note' + i)
    assert.equal(title.text, ['仅查看', '可评论', '可编辑'][i])
    assert.ok(invitationDoc.includes(`| ${title.text} | ${note.text} |`))
    for (const item of [title, note, layer(invite, 'symbol' + i)]) {
      assert.ok(item.x >= option.x && item.x + item.w <= option.x + option.w)
      assert.ok(item.y >= option.y && item.y + item.h <= option.y + option.h)
      assert.equal(present(state, item).interactive, false)
    }
    if (i) click(option)
    assert.deepEqual(selected(), [value])
    assert.equal(visible(state, layer(invite, 'edit-warning')), value === 'editor')
    assert.equal(visible(state, layer(invite, 'missing-access')), false)
    assert.notEqual(present(state, option).layer.bg, option.bg)
    assert.equal(present(state, submit).disabled, false)
    click(submit)
    assert.equal(present(state, role).layer.text, title.text + ' · ' + note.text)
    if (i < 2) {
      click(layer(preview, 'back'))
      assert.deepEqual(selected(), [value])
    }
  }
  click(layer(preview, 'action'))
  click(layer(members, 'action'))
  assert.deepEqual(selected(), ['viewer'])
  assert.deepEqual(design, invitationDesign())
})

test('clearing the required permission blocks preview until another role is selected', () => {
  const design = invitationDesign()
  const invite = design.pages.find((p) => p.id === 'invite')
  const get = (id) => invite.elements.find((l) => l.id === id)
  const empty = activate(createPlayback(design), get('permission0')).playback
  assert.equal(visible(empty, get('missing-access')), true)
  assert.equal(visible(empty, get('edit-warning')), false)
  assert.equal(present(empty, get('selection')).layer.text, '必选 · 0 / 1')
  assert.equal(present(empty, get('action')).disabled, true)
  assert.equal(activate(empty, get('action')).allowed, false)
  const valid = activate(empty, get('permission2')).playback
  assert.equal(visible(valid, get('missing-access')), false)
  assert.equal(visible(valid, get('edit-warning')), true)
  assert.equal(present(valid, get('selection')).layer.text, '必选 · 1 / 1')
  assert.equal(activate(valid, get('action')).allowed, true)
})

test('sample discussion stays anchored above actions or on an exact document excerpt', () => {
  const { pages } = invitationDesign()
  const threads = invitationThreads()
  assert.equal(threads.length, 4)
  assert.equal(threads.filter((t) => t.resolved).length, 1)
  assert.ok(threads.some((t) => t.messages.some((m) => m.ai)))
  const doc = threads.filter((t) => t.anchor.type === 'document')
  assert.equal(doc.length, 1)
  assert.ok(invitationDoc.includes(doc[0].anchor.quote))
  const pins = threads.filter((t) => t.anchor.type === 'page')
  assert.deepEqual(
    pins.map((t) => t.anchor.pageId),
    pages.map((p) => p.id),
  )
  for (const { anchor } of pins.filter((t) => !t.resolved)) {
    const page = pages.find((p) => p.id === anchor.pageId)
    const action = page.elements.find((e) => e.id === 'action')
    const gap = action.y - anchor.y * page.height
    assert.ok(gap >= 16 && gap <= 48)
    assert.ok(anchor.x * page.width > action.x && anchor.x * page.width < action.x + action.w)
  }
})

test('the default example keeps its brief, review cards and fresh discussions together', () => {
  const { detail, summary, threads, reviews } = invitationSample()
  assert.equal(detail.id, 'sample')
  assert.equal(detail.document, invitationDoc)
  assert.deepEqual(detail.design, invitationDesign())
  assert.equal(summary, '邀请流程首版评审')
  const discussions = threads()
  assert.equal(reviews.length, 3)
  for (const { name, topic } of reviews) {
    assert.ok(topic)
    const thread = discussions.find((item) => item.messages[0].author === name)
    assert.equal(thread.version, detail.version)
    thread.resolved = true
  }
  assert.equal(threads().filter((item) => !item.resolved).length, 3)
})
