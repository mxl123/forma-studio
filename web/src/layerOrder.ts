import type { Page } from './protoData.ts'

// Preserve paint order regardless of the order in which rows were selected.
export function expanded(page: Page, ids: string[]): string[] {
  const selected = new Set(ids)
  const groups = new Set<string>()
  for (const l of page.elements) if (selected.has(l.id) && l.groupId) groups.add(l.groupId)
  return page.elements
    .filter((l) => selected.has(l.id) || (l.groupId && groups.has(l.groupId)))
    .map((l) => l.id)
}

export function shiftLayer(page: Page, id: string, step: 1 | -1): Page {
  const block = expanded(page, [id])
  const end = step === 1 ? block.at(-1) : block[0]
  if (!end) return page
  const neighbor = page.elements[page.elements.findIndex((l) => l.id === end) + step]
  return neighbor ? sortLayers(page, block, neighbor.id, step === 1 ? 'before' : 'after') : page
}

// The list shows the topmost layer first; page.elements paints it last.
export function sortLayers(page: Page, ids: string[], target: string, edge: 'before' | 'after'): Page {
  const moving = new Set(expanded(page, ids))
  if (!moving.size || moving.has(target) || ids.some((id) => !moving.has(id))) return page
  const moved = page.elements.filter((l) => moving.has(l.id))
  if (moved.some((l) => l.locked)) return page
  const rest = page.elements.filter((l) => !moving.has(l.id))
  const anchors = expanded(page, [target])
  const anchor = edge === 'before' ? anchors.at(-1) : anchors[0]
  if (!anchor) return page
  const offset = rest.findIndex((l) => l.id === anchor) + (edge === 'before' ? 1 : 0)
  rest.splice(offset, 0, ...moved)
  if (rest.every((l, i) => l === page.elements[i])) return page
  return { ...page, elements: rest }
}
