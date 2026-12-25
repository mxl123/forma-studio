import type { Design, Page } from './protoData'

const encoder = new TextEncoder()
const sizes = new WeakMap<object, number>()
const bytes = (obj: object) => encoder.encode(JSON.stringify(obj)).byteLength

// The undo history stores immutable objects. A changed page, layer or
// collection gets a new identity; unreachable versions can be collected.
function cached<T extends object>(item: T, measure: (value: T) => number) {
  const previous = sizes.get(item)
  if (previous !== undefined) return previous
  const size = measure(item)
  sizes.set(item, size)
  return size
}
function contents<T extends object>(entries: T[], measure: (item: T) => number) {
  let n = Math.max(0, entries.length - 1)
  for (const entry of entries) n += cached(entry, measure)
  return n
}
function pageBytes(page: Page) {
  return bytes({ ...page, elements: [] }) + contents(page.elements, bytes)
}
export function canvasBytes(design: Design) {
  // The first measurement of a multi-page canvas is cheaper one page at a
  // time. On later edits start a layer cache only for pages that changed.
  const cold = design.pages.length > 1 && !design.pages.some((page) => sizes.has(page))
  const shell: Design = { ...design, pages: [] }
  let n = contents(design.pages, cold ? bytes : pageBytes)
  for (const key of ['groups', 'variables', 'machines'] as const) {
    const collection = design[key]
    if (!collection) continue
    shell[key] = []
    n += cached(collection, bytes) - 2 // The shell already includes [].
  }
  return n + bytes(shell)
}
