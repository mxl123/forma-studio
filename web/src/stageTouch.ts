type Point = { x: number; y: number }
type Bounds = { left: number; top: number; width: number; height: number }

export function pinchFrame(a: Point, b: Point) {
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, span: Math.hypot(a.x - b.x, a.y - b.y) }
}

export function pinchScale(scale: number, start: number, span: number, fit?: number) {
  if (!start) return scale
  const min = fit ?? Math.min(0.04, scale)
  return Math.max(min, Math.min(Math.max(3, scale), (scale * span) / start))
}

// The sheet may recenter or change gutters during zoom. Use its actual geometry.
export function anchorDelta(before: Bounds, after: Bounds, from: Point, to: Point) {
  return {
    x: after.left + ((from.x - before.left) * after.width) / before.width - to.x,
    y: after.top + ((from.y - before.top) * after.height) / before.height - to.y,
  }
}
