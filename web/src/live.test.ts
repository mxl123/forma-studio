/// <reference types="node" />
import test from 'node:test'
import assert from 'node:assert/strict'
import { ChangeSet } from '@codemirror/state'
import type { LiveBuffer as BufferType, LiveReply } from './liveBuffer'

const { LiveBuffer, difference } = (await import('./liveBuffer' + '.ts')) as typeof import('./liveBuffer')
type Edit = LiveReply['updates'][number]
function update(buffer: BufferType, from: number, to: number, insert: string) {
  buffer.state = buffer.state.update({ changes: { from, to, insert } }).state
}
function submitted(buffer: BufferType): Edit[] {
  return buffer.batch().map((changes) => ({ clientID: buffer.client, changes }))
}

test('two peers typing in the same paragraph rebase without losing either edit', () => {
  const initial = '探索😀详情'
  const a = new LiveBuffer('a', 0, initial),
    b = new LiveBuffer('b', 0, initial)
  update(a, 2, 2, '首页')
  update(b, 2, 2, '收藏')
  update(b, 6, 6, '\n')
  const first = submitted(a)
  b.receive(first)
  const next = submitted(b)
  a.receive([...first, ...next])
  b.receive(next)
  assert.equal(a.state.doc.toString(), b.state.doc.toString())
  assert.equal(a.state.doc.toString(), '探索首页收藏😀\n详情')
  assert.equal(a.pending || b.pending, false)
  assert.equal(b.revision, 3)
})

test('lost acknowledgement, another commit, and offline reload replay only unacknowledged changes', () => {
  const a = new LiveBuffer('a', 13, 'hello')
  update(a, 5, 5, '!')
  const accepted = submitted(a)
  update(a, 6, 6, '?')
  const copy = JSON.parse(JSON.stringify(a.recover('a')))
  const restored = new LiveBuffer('a', copy.revision, copy.base, copy.updates)
  restored.receive([...accepted, { clientID: 'version:7', changes: [[0, 'X'], 6] }])
  assert.equal(restored.state.doc.toString(), 'Xhello!?')
  assert.equal(restored.batch().length, 1)
  restored.receive(submitted(restored))
  assert.equal(restored.state.doc.toString(), 'Xhello!?')
  assert.equal(restored.pending, false)
  assert.equal(restored.revision, 16)
})

test('disjoint edits and concurrent deletions converge', () => {
  for (let i = 0; i < 20; i++) {
    const source = '12345678901234567890'
    const a = new LiveBuffer('one', 0, source)
    const b = new LiveBuffer('two', 0, source)
    update(a, 2, 12, '甲')
    update(b, i, Math.min(i + 3, 20), '乙')
    const first = submitted(a)
    b.receive(first)
    const next = submitted(b)
    a.receive([...first, ...next])
    b.receive(next)
    assert.equal(a.state.doc.toString(), b.state.doc.toString())
    assert.ok(a.state.doc.toString().includes('甲') && a.state.doc.toString().includes('乙'))
  }
})

test('toolbar diff replaces whole UTF-16 code points', () => {
  for (const [before, after] of [
    ['a😀b', 'a😃b'],
    ['a😀b', '😀b'],
    ['', '标题\n\n正文'],
    ['abc', 'abc'],
  ]) {
    const changes = ChangeSet.of(difference(before, after), before.length)
    assert.equal(changes.apply(new LiveBuffer('x', 0, before).state.doc).toString(), after)
    assert.ok(!/[\ud800-\udfff]/u.test(JSON.stringify(changes.toJSON())))
  }
})

test('a mapped acknowledgement can follow remote updates and survive reload without duplication', () => {
  const initial = '# 产品'
  const a = new LiveBuffer('a', 0, initial),
    b = new LiveBuffer('b', 0, initial)
  update(a, 2, 2, '😀')
  update(b, 2, 2, '新')
  update(b, 4, 5, '品类')
  const lost = b.recover('b')
  b.receive(submitted(a))
  const log = [...submitted(a), ...submitted(b)]
  const restored = new LiveBuffer('b', lost.revision, lost.base, lost.updates)
  update(restored, 0, 0, '文档')
  restored.receive(log)
  assert.equal(restored.revision, 3)
  assert.equal(restored.state.doc.toString(), '文档# 😀新产品类')
  assert.equal(restored.batch().length, 1)
  assert.equal(restored.recover('b').base, '# 😀新产品类')
  restored.receive(submitted(restored))
  assert.equal(restored.pending, false)
})

test('a cloned tab with the same client id cannot acknowledge a different mapped operation', () => {
  const a = new LiveBuffer('a', 0, 'xy')
  update(a, 1, 1, 'A')
  a.receive([
    { clientID: 'b', changes: [[0, 'B'], 2] },
    { clientID: 'a', changes: [2, [0, 'C'], 1] },
  ])
  assert.equal(a.state.doc.toString(), 'BxCAy')
  assert.equal(a.pending, true)
  assert.deepEqual(a.batch(), [[3, [0, 'A'], 1]])
})
