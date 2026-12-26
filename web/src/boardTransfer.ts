import { bounds, members } from './layerActions.ts'
import { expanded } from './layerOrder.ts'
import { clamp, type Design, type Page } from './protoData.ts'
import type { XY } from './placement.ts'

export type BoardTransfer = {
  from: Page
  to: Page
  ids: string[]
  original: string[]
  box: ReturnType<typeof bounds>
}

// IDs are page-local. Reserve all original IDs before resolving collisions so
// that a duplicate "item" cannot also claim a following layer named "item_2".
function destinationIds(source: string[], destination: string[]) {
  const reserved = new Set([...source, ...destination])
  const taken = new Set(destination)
  const result = new Map<string, string>()
  for (const id of new Set(source)) {
    let key = id
    if (taken.has(id)) {
      let i = 2
      do {
        key = id.slice(0, 58) + '_' + i++
      } while (reserved.has(key))
      reserved.add(key)
    }
    result.set(id, key)
  }
  return result
}

export function transferLayers(
  source: Page,
  destination: Page,
  selection: string[],
  at?: XY,
): BoardTransfer | string {
  if (source.id === destination.id || !selection.length) return '请选择另一个画板。'
  const original = expanded(source, selection)
  if (selection.some((id) => !original.includes(id))) return '所选图层已变化，请重新选择。'
  const moving = members(source, original)
  if (moving.some((l) => l.locked)) return '选区中有锁定图层，请先解锁。'
  if (destination.elements.length + moving.length > 300) return '目标画板最多可放 300 个图层。'
  const b = bounds(moving)
  if (b.w > destination.width || b.h > destination.height) return '目标画板放不下整个选区，请先缩小组件。'
  const x = clamp(at?.x ?? b.x, 0, destination.width - b.w)
  const y = clamp(at?.y ?? b.y, 0, destination.height - b.h)
  const names = destinationIds(
    original,
    destination.elements.map((l) => l.id),
  )
  const groups = destinationIds(
    moving.flatMap((l) => (l.groupId ? [l.groupId] : [])),
    destination.elements.flatMap((l) => (l.groupId ? [l.groupId] : [])),
  )
  const layers = moving.map((l) => {
    const next = { ...l, id: names.get(l.id)!, x: l.x + x - b.x, y: l.y + y - b.y }
    if (l.groupId) next.groupId = groups.get(l.groupId)
    // Option values default to the layer ID but are shared across pages.
    if (next.id !== l.id && l.behavior?.kind === 'option' && !l.behavior.value)
      next.behavior = { ...l.behavior, value: l.id }
    return next
  })
  return {
    original,
    ids: layers.map((l) => l.id),
    from: { ...source, elements: source.elements.filter((l) => !names.has(l.id)) },
    to: { ...destination, elements: [...destination.elements, ...layers] },
    box: { ...b, x, y },
  }
}

export function transferDesign(design: Design, result: BoardTransfer): Design {
  return {
    ...design,
    pages: design.pages.map((p) =>
      p.id === result.from.id ? result.from : p.id === result.to.id ? result.to : p,
    ),
  }
}
