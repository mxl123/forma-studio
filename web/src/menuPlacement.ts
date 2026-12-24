// Client coordinates are independent of the artboard's zoom and scroll.
export function menuAxis(point: number, length: number, offset: number, extent: number) {
  const start = offset + 8
  const end = offset + extent - 8 - length
  const after = point + 3
  const before = point - length - 3
  return Math.max(start, Math.min(end, after <= end || before < start ? after : before))
}
