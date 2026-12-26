import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  animationLength,
  frame,
  frameTime,
  insertFrame,
  keyframes,
  makeAnimation,
  playLayer,
  presetNames,
  startAnimation,
} from './layerAnimation.ts'
import { mergeCanvas } from './canvasMerge.ts'
import { packShow, unpackShow } from './offline/format.ts'

test('all presets settle exactly at the static design and stay within the published timing limits', () => {
  for (const key in presetNames) {
    const a = makeAnimation(key)
    assert.ok(a.frames.length >= 2 && a.frames.length <= 12)
    assert.ok(a.duration >= 160 && a.duration <= 10000)
    assert.equal(a.frames[0].at, 0)
    assert.ok(a.frames.slice(1).every((f, i) => f.at > a.frames[i].at))
    assert.deepEqual(a.frames.at(-1), frame(100))
    assert.equal(keyframes(a).at(-1).transform, 'translate(0px, 0px) rotate(0deg) scale(1)')
  }
})
test('inserting a keyframe interpolates numeric properties without moving its neighbours', () => {
  const source = [frame(0, { x: -80, y: 20, scale: 50, rotate: -60, opacity: 0 }), frame(100)]
  const item = insertFrame(source, 1)
  assert.equal(item.index, 1)
  assert.deepEqual(item.frames[1], frame(50, { x: -40, y: 10, scale: 75, rotate: -30, opacity: 50 }))
  assert.equal(source.length, 2)
  assert.equal(insertFrame([frame(0), frame(1), frame(100)], 0), undefined)
  assert.equal(
    insertFrame(
      Array.from({ length: 12 }, (_, i) => frame(i * 9)),
      3,
    ),
    undefined,
  )
})
test('timeline has real offsets and per-segment easing with finite delays and loops', () => {
  const a = { ...makeAnimation('pop'), delay: 220, iterations: 3, duration: 800 }
  assert.equal(animationLength(a), 2620)
  assert.equal(frameTime(a, 1), 740)
  assert.equal(frameTime(a, a.frames.length - 1), 2620)
  const { frames, options } = startAnimation({ animate: (frames, options) => ({ frames, options }) }, a)
  assert.equal(frames[1].offset, 0.65)
  assert.equal(frames[1].easing, 'ease-out')
  assert.deepEqual(options, {
    id: 'forma-layer',
    delay: 220,
    duration: 800,
    iterations: 3,
    fill: 'backwards',
  })
})
test('a second click replaces the previous run and reduced motion skips playback', () => {
  let calls = 0,
    cancelled = 0,
    reduce = false
  const target = {
    animate: () => {
      calls++
      return { cancel: () => cancelled++ }
    },
  }
  const previous = globalThis.matchMedia
  globalThis.matchMedia = (q) => {
    assert.equal(q, '(prefers-reduced-motion: reduce)')
    return { matches: reduce }
  }
  try {
    const a = makeAnimation('shake')
    const first = playLayer(target, a)
    const second = playLayer(target, a)
    first()
    assert.equal(cancelled, 1)
    second()
    assert.equal(cancelled, 2)
    reduce = true
    assert.equal(playLayer(target, a), undefined)
    assert.equal(playLayer({}, a), undefined)
    assert.equal(calls, 2)
  } finally {
    if (previous) globalThis.matchMedia = previous
    else delete globalThis.matchMedia
  }
})
const design = (animation) => ({
  pages: [
    {
      id: 'p',
      device: 'app',
      name: '首页',
      width: 390,
      height: 844,
      elements: [{ id: 'a', type: 'text', x: 0, y: 0, w: 60, h: 44, text: '首页', animation }],
    },
  ],
})
test('conflicting keyframes are resolved as an entire track and unrelated edits can merge', () => {
  const a = makeAnimation('pop')
  const b = { ...a, duration: 720 }
  const c = { ...a, frames: insertFrame(a.frames, 0).frames }
  const merge = mergeCanvas(design(a), design(b), design(c))
  assert.equal(merge.conflicts[0].path, '/pages/p/elements/a/animation')
  assert.deepEqual(mergeCanvas(design(a), design(b), design(c), 'team').design, design(c))
  const other = design(a)
  other.pages[0].elements[0].text = '标题'
  const merged = mergeCanvas(design(a), design(c), other)
  assert.equal(merged.design.pages[0].elements[0].text, '标题')
  assert.deepEqual(merged.design.pages[0].elements[0].animation, c)
})
test('offline HTML keeps keyframes but never carries external design references', async () => {
  const model = design(makeAnimation('spin'))
  model.guide = { kind: 'figma', fileKey: 'PrivateExample' }
  const show = await packShow('动画', 'v1', model, () => {
    throw Error('unexpected asset')
  })
  assert.doesNotMatch(JSON.stringify(show), /PrivateExample|figma/)
  assert.deepEqual(unpackShow(JSON.parse(JSON.stringify(show))).design.pages, model.pages)
})
