import type { Design, Page } from './protoData'

const encoder = new TextEncoder()
const sizes = new WeakMap<object, number>()
// A UTF-16 code unit needs at most three bytes in UTF-8. Reuse a small
// buffer for layer edits and keep large pages out of the retained heap.
const scratch = new Uint8Array(4096)
function bytes(obj: object) {
  const json = JSON.stringify(obj)
  return json.length * 3 <= scratch.length
    ? encoder.encodeInto(json, scratch).written
    : encoder.encode(json).byteLength
}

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
// A typical drag changes a single item in a large, stable array. Compare
// identities first, so unchanged layers require no lookup or serialization.
function layerBytes(items: Page['elements'], previous?: Page['elements']) {
  const known = sizes.get(items)
  if (known !== undefined) return known - 2
  const prior = previous && sizes.get(previous)
  let n = 0
  if (previous && prior !== undefined && previous.length === items.length) {
    n = prior - 2
    for (let i = 0; i < items.length; i++) {
      if (items[i] !== previous[i]) n += cached(items[i], bytes) - cached(previous[i], bytes)
    }
  } else n = contents(items, bytes)
  sizes.set(items, n + 2) // Cache full wire sizes, including both array brackets.
  return n
}
export function canvasBytes(design: Design, previous?: Design) {
  // The first measurement of a multi-page canvas is cheaper one page at a
  // time. On later edits start a layer cache only for pages that changed.
  const cold = design.pages.length > 1 && !design.pages.some((page) => sizes.has(page))
  const shell: Design = { ...design, pages: [] }
  let n = Math.max(0, design.pages.length - 1)
  for (let i = 0; i < design.pages.length; i++) {
    const page = design.pages[i]
    let size = sizes.get(page)
    if (size === undefined) {
      size = cold
        ? bytes(page)
        : bytes({ ...page, elements: [] }) + layerBytes(page.elements, previous?.pages[i]?.elements)
      sizes.set(page, size)
    }
    n += size
  }
  for (const key of ['groups', 'variables', 'machines'] as const) {
    const collection = design[key]
    if (!collection) continue
    shell[key] = []
    n += cached(collection, bytes) - 2 // The shell already includes [].
  }
  return n + bytes(shell)
}
