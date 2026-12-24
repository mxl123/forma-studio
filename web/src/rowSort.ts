export type Edge = 'before' | 'after'
export type Drop = { target: string; edge: Edge }

// A release on the centre of a neighbouring row should cross the neighbour,
// in either direction. Use the whole group as the hit area.
export function dropEdge(y: number, top: number, bottom: number, fromAbove: boolean): Edge {
  const delta = y - (top + bottom) / 2
  if (Math.abs(delta) <= 2) return fromAbove ? 'after' : 'before'
  return delta > 0 ? 'after' : 'before'
}

export function edgeScroll(y: number, top: number, bottom: number) {
  if (y < top || y > bottom || bottom <= top) return 0
  const band = Math.min(36, (bottom - top) / 3)
  if (y < top + band) return -Math.ceil((top + band - y) / 3)
  if (y > bottom - band) return Math.ceil((y - bottom + band) / 3)
  return 0
}
