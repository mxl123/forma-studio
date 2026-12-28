import test from 'node:test'
import assert from 'node:assert/strict'
import { frame, editingFrame, focusScroll, toolbarLayout, revealPosition, keepPosition } from './viewport.ts'

test('edit scales adjacent phones together and preserves a readable single phone on touch', () => {
  const pages = ['a', 'b', 'c'].map((id) => ({ id, width: 390, height: 844 }))
  const wide = editingFrame({ w: 870, h: 630 }, pages, 'a', null)
  assert.ok(wide.scale >= 0.5)
  assert.ok(3 * 390 * wide.scale + 2 * wide.gap + 2 * wide.pad <= 870.001)
  const narrow = editingFrame({ w: 390, h: 650 }, pages, 'a', null)
  assert.ok(narrow.scale > 0.55)
  assert.equal(narrow.pad * 2 + 390 * narrow.scale, 390)
  assert.equal(editingFrame({ w: 390, h: 650 }, pages, 'a', 1.8).scale, 1.8)
  assert.deepEqual(
    editingFrame({ w: 390, h: 650 }, [pages[0], { ...pages[1], height: 3000 }], 'a', null),
    narrow,
  )
})

const mobile = { left: 0, top: 106, width: 390, height: 738 }
const board = { left: 420, top: 160, width: 274, height: 593 }

test('a comment near the edge focuses the whole phone when it fits', () => {
  const delta = focusScroll(mobile, board, 0.82, 0.89)
  assert.equal(board.left - delta.left, 58)
  assert.equal(delta.top, 0)
})

test('visible artboards stay still when a pin is selected', () => {
  const view = { left: 220, top: 68, width: 880, height: 832 }
  const second = { left: 700, top: 120, width: 320, height: 690 }
  assert.deepEqual(focusScroll(view, second, 1, 1), { left: 0, top: 0 })
})

test('a pin hidden under the dock on a tall board is brought into view without moving horizontally', () => {
  const zoomed = { left: -50, top: 106, width: 600, height: 1200 }
  assert.deepEqual(focusScroll(mobile, zoomed, 0.4, 0.6), { left: 0, top: 387 })
  assert.deepEqual(focusScroll(mobile, zoomed, 0.9, 0.4), { left: 295, top: 0 })
})

const phones = Array.from({ length: 3 }, () => ({ width: 390, height: 844 }))

test('wide review fits three linked mobile boards and leaves room for labels and tools', () => {
  for (const w of [760, 880, 1200]) {
    const { pad, gap, scale } = frame({ w, h: 832 }, phones, true, null, false)
    assert.ok(pad >= 18 && gap >= 50)
    assert.ok(2 * pad + 2 * gap + scale * 390 * 3 <= w + 0.01)
    assert.ok(scale * 844 <= 832 - 214)
  }
})

test('mobile review displays one complete board and playback reserves no dock', () => {
  for (const w of [320, 390, 430]) {
    const { pad, gap, scale } = frame({ w, h: 738 }, phones, true, null, false)
    assert.ok(pad + gap + 390 * scale > w)
    assert.ok(Math.abs(pad * 2 + 390 * scale - w) < 0.01)
    const play = frame({ w, h: 778 }, [phones[0]], false, null, true)
    assert.equal(play.gap, 0)
    assert.ok(play.scale > scale && play.scale * 844 <= 758)
  }
})

test('mobile playback honors manual zoom and centers boards smaller than the stage', () => {
  const view = { w: 390, h: 778 }
  const play = (zoom) => frame(view, [phones[0]], false, zoom, true)
  assert.deepEqual(play(1.8), { gap: 0, pad: 8, scale: 1.8 })
  assert.deepEqual(play(0.5), { gap: 0, pad: 97.5, scale: 0.5 })
  assert.equal(play(null).scale, 758 / 844)
})

test('full-screen playback respects manual zoom in portrait and landscape', () => {
  for (const view of [
    { w: 390, h: 844 },
    { w: 844, h: 390 },
  ]) {
    for (const scale of [0.4, 1.8]) {
      assert.deepEqual(frame(view, [phones[0]], false, scale, true, true), { gap: 0, pad: 0, scale })
    }
  }
})

test('short laptop fits a readable board between its title and dock without cropping', () => {
  for (const height of [600, 720]) {
    const editHeight = height - 52 - 44
    const edit = frame({ w: 980, h: editHeight }, [phones[0]], false, null, false)
    assert.ok(edit.scale * 844 >= editHeight - 96)
    assert.ok(edit.scale * 844 <= editHeight - 84)
    const review = frame({ w: 1080, h: height - 52 }, phones, true, null, false)
    assert.ok(review.scale * 844 >= height - 52 - 184)
    assert.ok(review.scale * 844 <= height - 52 - 170)
    assert.equal(frame({ w: 980, h: editHeight }, phones, false, 1, false).scale, 1)
  }
})

test('small toolbars fit the selection tools and every visible insertion target', () => {
  for (let w = 320; w < 720; w++) {
    const { compact, visibleKinds } = toolbarLayout(w, 7)
    assert.ok(compact)
    assert.ok(visibleKinds >= 2 && visibleKinds <= 7)
    const count = 3 + visibleKinds + Number(visibleKinds < 7)
    assert.ok(count * 45 + 50 <= w, 'dock clipped at ' + w)
  }
  assert.deepEqual(toolbarLayout(320, 7), { compact: true, visibleKinds: 2 })
  assert.deepEqual(toolbarLayout(390, 7), { compact: true, visibleKinds: 3 })
  assert.deepEqual(toolbarLayout(720, 7), { compact: false, visibleKinds: 7 })
})

test('mobile presentation uses the full safe rectangle, including after rotation, without cropping', () => {
  assert.deepEqual(frame({ w: 390, h: 844 }, phones, false, null, true, true), { gap: 0, pad: 0, scale: 1 })
  for (const [w, h] of [
    [320, 568],
    [390, 763],
    [844, 390],
    [768, 1024],
    [1366, 1024],
  ]) {
    const { scale } = frame({ w, h }, phones, false, null, true, true)
    assert.ok(390 * scale <= w + 0.01 && 844 * scale <= h + 0.01)
    assert.ok(Math.abs(390 * scale - w) < 0.01 || Math.abs(844 * scale - h) < 0.01)
  }
})

test('presentation hint leaves working hotspots and fields reachable, even if their state changes', () => {
  const view = { w: 390, h: 844 }
  const page = { width: 390, height: 844, elements: [] }
  const area = { x: 150, y: 0, w: 90, h: 44 }
  assert.equal(revealPosition(view, page, 1), 50)
  for (const props of [
    { link: 'next' },
    { type: 'input' },
    { behavior: { kind: 'option' } },
    { effect: { event: 'save' } },
  ]) {
    page.elements = [{ ...area, ...props }]
    assert.equal(revealPosition(view, page, 1), 25)
  }
  page.elements.push({ ...area, x: 30, link: 'back' })
  assert.equal(revealPosition(view, page, 1), 75)
  page.elements = [{ ...area, type: 'text' }]
  assert.equal(revealPosition(view, page, 1), 50)
  page.elements = [{ x: 0, y: 0, w: 390, h: 844, type: 'hotspot', link: 'next' }]
  assert.equal(revealPosition(view, page, 1), undefined)
  assert.equal(revealPosition({ w: 844, h: 390 }, page, 390 / 844), 25)
  assert.equal(revealPosition({ w: 390, h: 1000 }, page, 1), 50)
  assert.equal(revealPosition({ w: 0, h: 0 }, page, 1), undefined)
})

test('changing tools preserves the board position when panels cover or reveal canvas space', () => {
  // After opening the editor, its navigation covers part of the first board.
  assert.deepEqual(keepPosition(-300.5, 1502, 948, 18), { before: 18.5, after: 18, scroll: 319 })
  // Closing the panel reveals space without centering a short row of boards.
  assert.deepEqual(keepPosition(252, 736, 1440, 18), { before: 252, after: 452, scroll: 0 })
  // Room below a panned board must keep the browser from clamping the scroll.
  assert.deepEqual(keepPosition(-200, 844, 800, 80), { before: 80, after: 156, scroll: 280 })
})
