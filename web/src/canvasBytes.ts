import type { Design, Page } from './protoData'

const encoder = new TextEncoder()
const sizes = new WeakMap<object, number>()
const bytes = (obj: object) => encoder.encode(JSON.stringify(obj)).byteLength

// Pages and layers in undo history are immutable. Only a replacement object
// needs measuring again. The parent accounts for [] and we add commas here.
function contents<T extends object>(entries: T[], measure: (item: T) => number) {
  let n = Math.max(0, entries.length - 1)
  for (const entry of entries) {
    let size = sizes.get(entry)
    if (size === undefined) {
      size = measure(entry)
      sizes.set(entry, size)
    }
    n += size
  }
  return n
}
function pageBytes(page: Page) {
  return bytes({ ...page, elements: [] }) + contents(page.elements, bytes)
}
export function canvasBytes(design: Design) {
  const cold = design.pages.length > 1 && !design.pages.some((page) => sizes.has(page))
  return bytes({ ...design, pages: [] }) + contents(design.pages, cold ? bytes : pageBytes)
}
