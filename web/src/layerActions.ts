import { clamp, uid, type Page, type Design, type Layer } from './protoData.ts'
import { expanded, sortLayers } from './layerOrder.ts'
import type { XY } from './placement.ts'

export type Align = 'left' | 'centerX' | 'right' | 'top' | 'centerY' | 'bottom' | 'spaceX' | 'spaceY'
export type LayerAction =
  | 'lock'
  | 'unlock'
  | 'hide'
  | 'show'
  | 'duplicate'
  | 'delete'
  | 'front'
  | 'back'
  | 'group'
  | 'ungroup'
  | { name: string; previous?: string }
  | { target: string; edge: 'before' | 'after' }
  | { align: Align }
export type LayerControls = {
  ids: string[]
  select: (id: string, additive: boolean, range: boolean, single?: boolean, order?: string[]) => void
  run: (ids: string[], action: LayerAction) => void
}

export type Box = XY & { w: number; h: number }
export function bounds(layers: Box[]): Box {
  if (!layers.length) return { x: 0, y: 0, w: 0, h: 0 }
  const x = Math.min(...layers.map((l) => l.x)),
    y = Math.min(...layers.map((l) => l.y))
  return {
    x,
    y,
    w: Math.max(...layers.map((l) => l.x + l.w)) - x,
    h: Math.max(...layers.map((l) => l.y + l.h)) - y,
  }
}
export function members(page: Page, ids: string[]) {
  const wanted = new Set(ids)
  return page.elements.filter((l) => wanted.has(l.id))
}
export function pickedIds(page: Page, previous: string[], id: string, additive: boolean, single = false) {
  const picked = single ? [id] : expanded(page, [id])
  if (!additive) return picked
  if (picked.every((k) => previous.includes(k))) return previous.filter((k) => !picked.includes(k))
  return [...new Set([...previous, ...picked])]
}
export function layerRange(order: string[], anchor: string | undefined, id: string) {
  const first = anchor ? order.indexOf(anchor) : -1
  const last = order.indexOf(id)
  if (first < 0 || last < 0) return [id]
  return order.slice(Math.min(first, last), Math.max(first, last) + 1)
}
export function enclosed(page: Page, box: Box, selectable: (layer: Layer) => boolean = () => true) {
  const hits = page.elements.filter(
    (l) =>
      !l.locked &&
      !l.hidden &&
      l.x >= box.x &&
      l.y >= box.y &&
      l.x + l.w <= box.x + box.w &&
      l.y + l.h <= box.y + box.h &&
      selectable(l),
  )
  const blocked = new Set(page.elements.filter((l) => l.locked && l.groupId).map((l) => l.groupId))
  return expanded(
    page,
    hits.filter((l) => !blocked.has(l.groupId)).map((l) => l.id),
  )
}

// Clamp a shared offset, never the individual layers, to keep spacing intact.
export function translate(page: Page, layers: Layer[], dx: number, dy: number): Page {
  if (!layers.length || layers.some((l) => l.locked)) return page
  const b = bounds(layers)
  dx = clamp(dx, -b.x, page.width - b.w - b.x)
  dy = clamp(dy, -b.y, page.height - b.h - b.y)
  if (!dx && !dy) return page
  const selected = new Set(layers)
  return {
    ...page,
    elements: page.elements.map((l) => (selected.has(l) ? { ...l, x: l.x + dx, y: l.y + dy } : l)),
  }
}
export function units(layers: Layer[]) {
  const blocks = new Map<string, Layer[]>()
  for (const l of layers) {
    const key = l.groupId ? 'g:' + l.groupId : 'l:' + l.id
    const list = blocks.get(key) ?? []
    list.push(l)
    blocks.set(key, list)
  }
  return [...blocks.values()].map((items) => ({ ...bounds(items), items }))
}
export function arrange(page: Page, layers: Layer[], align: Align): Page {
  const blocks = units(layers)
  const space = align === 'spaceX' || align === 'spaceY'
  if (blocks.length < (space ? 3 : 2) || layers.some((l) => l.locked)) return page
  const horizontal = ['left', 'centerX', 'right', 'spaceX'].includes(align)
  const axis = horizontal ? 'x' : 'y'
  const size = horizontal ? 'w' : 'h'
  const b = bounds(layers)
  const shifts = new Map<Layer, number>()
  if (space) blocks.sort((a, b) => a[axis] - b[axis])
  const gap = (b[size] - blocks.reduce((n, g) => n + g[size], 0)) / (blocks.length - 1)
  let cursor = b[axis]
  for (const g of blocks) {
    const factor =
      align === 'centerX' || align === 'centerY' ? 0.5 : align === 'right' || align === 'bottom' ? 1 : 0
    const dest = space ? cursor : b[axis] + factor * (b[size] - g[size])
    const delta = clamp(dest, b[axis], b[axis] + b[size] - g[size]) - g[axis]
    if (delta) for (const item of g.items) shifts.set(item, delta)
    cursor += g[size] + gap
  }
  if (!shifts.size) return page
  return {
    ...page,
    elements: page.elements.map((l) => (shifts.has(l) ? { ...l, [axis]: l[axis] + shifts.get(l)! } : l)),
  }
}
export function duplicateLayers(design: Design, page: Page, sources: Layer[], at?: XY) {
  if (!sources.length || sources.length + page.elements.length > 300) return
  const b = bounds(sources)
  if (b.w > page.width || b.h > page.height) return
  const dx = clamp(at?.x ?? b.x + 16, 0, page.width - b.w) - b.x
  const dy = clamp(at?.y ?? b.y + 16, 0, page.height - b.h) - b.y
  const groups = new Map<string, string>()
  for (const { items } of units(sources)) {
    const group = items[0].groupId
    if (group && items.length > 1) groups.set(group, uid())
  }
  const copies = sources.map((l) => {
    const copy = { ...l, id: uid(), x: l.x + dx, y: l.y + dy }
    if (l.groupId) {
      if (groups.has(l.groupId)) copy.groupId = groups.get(l.groupId)
      else delete copy.groupId
    }
    if (copy.link && !design.pages.some((p) => p.id === copy.link)) delete copy.link
    if (l.behavior?.kind === 'option') copy.behavior = { kind: 'option', group: l.behavior.group }
    return copy
  })
  return { page: { ...page, elements: [...page.elements, ...copies] }, ids: copies.map((l) => l.id) }
}

export function layerChange(page: Page, ids: string[], action: Exclude<LayerAction, 'duplicate'>): Page {
  const targets = action === 'front' || action === 'back' ? expanded(page, ids) : ids
  const layers = members(page, targets)
  if (!layers.length || layers.length !== new Set(targets).size || ids.some((id) => !targets.includes(id)))
    return page
  if (layers.some((l) => l.locked) && !['show', 'hide', 'unlock', 'lock'].includes(String(action)))
    return page
  if (typeof action === 'object') {
    if ('target' in action) return sortLayers(page, ids, action.target, action.edge)
    if ('align' in action) return arrange(page, layers, action.align)
    const l = layers[0],
      name = action.name.trim()
    if (layers.length !== 1 || l.name !== action.previous || name === l.name || Array.from(name).length > 80)
      return page
    const item: Layer = { ...l, name }
    if (!name) delete item.name
    return { ...page, elements: page.elements.map((el) => (el === l ? item : el)) }
  }
  const list = new Set(layers)
  const rest = page.elements.filter((l) => !list.has(l))
  if (action === 'delete') return { ...page, elements: rest }
  if (action === 'front' || action === 'back') {
    const elements = action === 'front' ? [...rest, ...layers] : [...layers, ...rest]
    return elements.every((l, i) => l === page.elements[i]) ? page : { ...page, elements }
  }
  const groups = new Set(layers.map((l) => l.groupId).filter(Boolean))
  if (action === 'group' && (layers.length < 2 || units(layers).length < 2)) return page
  if (action === 'ungroup' && (!groups.size || page.elements.some((l) => l.locked && groups.has(l.groupId))))
    return page
  if (action === 'group') {
    const top = page.elements.indexOf(layers[layers.length - 1])
    const groupId = uid()
    rest.splice(top + 1 - layers.length, 0, ...layers.map((l) => ({ ...l, groupId })))
    return { ...page, elements: rest }
  }
  return {
    ...page,
    elements: page.elements.map((l) => {
      if (action === 'ungroup' && groups.has(l.groupId)) {
        const { groupId: _, ...ungrouped } = l
        return ungrouped
      }
      if (!list.has(l)) return l
      const item = { ...l }
      if (action === 'lock') item.locked = true
      if (action === 'unlock') delete item.locked
      if (action === 'hide') item.hidden = true
      if (action === 'show') delete item.hidden
      return item
    }),
  }
}
