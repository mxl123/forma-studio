import type { Page } from './protoData'

export type Viewport = { w: number; h: number }

// A panel can move the viewport edge past the first board. Keep the same
// screen coordinate with scroll on that side and enough space on the other
// side that the browser won't clamp the scroll when the panel closes.
export function keepPosition(start: number, size: number, available: number, gutter: number) {
  const scroll = Math.max(0, Math.ceil(gutter - start))
  return { before: start + scroll, after: Math.max(gutter, available - start - size), scroll }
}

// Short windows use the same compact dock and margins in prototype.css.
export const shortStage = (view: Viewport) => view.w >= 600 && view.h < 700

// Reserve the three selection tools, one divider, and safe space for both
// gutters. The remaining cells each fit a 44px touch target and a 1px gap.
export function toolbarLayout(width: number, kinds: number) {
  const compact = width < 720
  const cells = Math.max(1, Math.floor((width - 50) / 45) - 3)
  const visibleKinds = !compact || cells >= kinds ? kinds : cells - 1
  return { compact, visibleKinds }
}

export function frame(
  view: Viewport,
  pages: Page[],
  review: boolean,
  zoom: number | null,
  play: boolean,
  presentation = false,
) {
  if (play && presentation && view.w > 0 && view.h > 0) {
    const page = pages[0]
    const scale = zoom ?? Math.min(view.w / page.width, view.h / page.height)
    return { gap: 0, pad: 0, scale }
  }
  if (play && view.w <= 520) {
    const page = pages[0]
    const scale =
      zoom ?? Math.max(0.04, Math.min((view.w - 16) / page.width, (view.h - 20) / page.height, 1.3))
    return { gap: 0, pad: Math.max(8, (view.w - page.width * scale) / 2), scale }
  }
  const overview =
    review && view.w >= 760 && pages.length >= 3 && pages.slice(0, 3).every((p) => p.height > p.width)
  let gap = overview ? Math.min(84, Math.round(view.w * 0.083)) : view.w >= 600 ? 52 : 26
  const maxHeight = Math.max(...pages.map((p) => p.height))
  const reserved = shortStage(view) ? (review ? 180 : 92) : review ? (view.w >= 600 ? 214 : 156) : 124
  const heightFit = Math.max(100, view.h - reserved) / maxHeight
  let total = pages[0].width
  let n = 1
  if (review) {
    for (const next of pages.slice(1, 3)) {
      const fit = (view.w - 64 - gap * n) / (total + next.width)
      if (view.w < 520 || fit < Math.min(overview ? 0.45 : 0.67, heightFit * 0.85)) break
      total += next.width
      n++
    }
  }
  const widthFit = (view.w - (view.w < 500 ? 42 : 64) - gap * (n - 1)) / total
  const scale = zoom ?? Math.max(0.04, Math.min(widthFit, heightFit, review ? 1.07 : 1.3))
  // Leave full boards visible in the initial view, even on narrow displays.
  if (!zoom && n < pages.length) gap = Math.max(gap, (view.w - total * scale + 30) / (n + 1))
  const pad = Math.max(18, (view.w - total * scale - gap * (n - 1)) / 2)
  return { gap, pad, scale }
}

// The selected board changes during a drag. Only explicit navigation or fit
// changes this reference, so touching an adjacent board cannot move the world.
export function editingFrame(view: Viewport, pages: Page[], reference: string, zoom: number | null) {
  const page = pages.find((p) => p.id === reference) ?? pages[0]
  const gap = view.w < 520 ? 32 : 48
  const gutter = view.w < 520 ? 24 : 32
  const height = Math.max(100, view.h - (shortStage(view) ? 132 : 158))
  const maxScale = Math.max(0.04, Math.min(1.3, height / page.height, (view.w - 2 * gutter) / page.width))
  let content = page.width
  let count = 1
  let scale = zoom ?? maxScale
  if (!zoom && view.w >= 560 && pages.every((p) => p.width === page.width)) {
    for (const p of pages.slice(1, 3)) {
      const fit = (view.w - 2 * gutter - gap * count) / (content + p.width)
      if (fit < Math.max(0.45, maxScale * 0.84)) break
      scale = Math.min(maxScale, fit)
      content += p.width
      count++
    }
  }
  const pad = Math.max(gutter, (view.w - content * scale - (count - 1) * gap) / 2)
  return { gap, pad, scale }
}

// Place the 52 × 44 presentation hint above a tap target that also opens
// the controls after it fades. Reserve space for conditional interactions
// even before they appear. A full-bleed link needs a persistent exit.
export function revealPosition(view: Viewport, page: Page, scale: number) {
  if (view.w < 52 || view.h < 44) return
  const left = (view.w - page.width * scale) / 2
  const top = (view.h - page.height * scale) / 2
  return [50, 25, 75, 12, 88].find((percent) => {
    const x = (view.w * percent) / 100
    if (x < 26 || x + 26 > view.w) return false
    return !page.elements.some((layer) => {
      if (
        layer.hidden ||
        !(
          layer.link ||
          layer.behavior ||
          layer.effect ||
          layer.animation?.trigger === 'tap' ||
          layer.type === 'input'
        )
      )
        return false
      const start = left + layer.x * scale
      return start < x + 26 && start + layer.w * scale > x - 26 && top + layer.y * scale < 44
    })
  })
}

// Keep the whole artboard visible where possible. For a zoomed-in board only
// move the axes where the pin is offscreen or underneath the bottom toolbar.
type Rect = { left: number; top: number; width: number; height: number }

export function focusScroll(view: Rect, board: Rect, x: number, y: number, force = false) {
  function shift(start: number, size: number, available: number, fraction: number) {
    if (size <= available - 32) {
      if (!force && start >= 8 && start + size <= available - 8) return 0
      return start + (size - available) / 2
    }
    const point = start + fraction * size
    if (!force && point >= 24 && point <= available - 24) return 0
    return point - available / 2
  }
  return {
    left: shift(board.left - view.left, board.width, view.width, x),
    top: shift(board.top - view.top, board.height, Math.max(1, view.height - 72), y),
  }
}
