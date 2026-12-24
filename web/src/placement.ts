import { bound, clamp, type Page, type Layer, type Kind } from './protoData.ts'
export type XY = { x: number; y: number }
export type Placement = { type: Kind; icon?: string }
export const toolKeys: Record<Kind, string> = {
  text: 'T',
  rect: 'R',
  image: 'I',
  icon: 'O',
  input: 'U',
  button: 'B',
  hotspot: 'H',
}
type Box = { left: number; top: number; width: number; height: number }

export function onPage(page: Page, box: Box, client: XY): XY {
  return {
    x: clamp(((client.x - box.left) * page.width) / box.width, 0, page.width),
    y: clamp(((client.y - box.top) * page.height) / box.height, 0, page.height),
  }
}
export function positioned(layer: Layer, page: Page, at: XY, to?: XY): Layer {
  const icon = layer.type === 'icon'
  if (!icon && to && Math.hypot(to.x - at.x, to.y - at.y) >= 4) {
    return bound(
      {
        ...layer,
        x: Math.min(to.x, at.x),
        y: Math.min(to.y, at.y),
        w: Math.max(8, Math.abs(to.x - at.x)),
        h: Math.max(layer.type === 'text' ? 28 : 8, Math.abs(to.y - at.y)),
      },
      page,
    )
  }
  if (layer.type === 'text')
    return bound(
      { ...layer, x: at.x, y: at.y - 16, h: 32, w: Math.min(layer.w, Math.max(48, page.width - at.x)) },
      page,
    )
  if (icon) return bound({ ...layer, x: at.x - layer.w / 2, y: at.y - layer.h / 2 }, page)
  return bound({ ...layer, ...at }, page)
}
export function reorder(page: Page, id: string, edge: 'front' | 'back') {
  const item = page.elements.find((l) => l.id === id)
  if (!item) return page
  const rest = page.elements.filter((l) => l.id !== id)
  return { ...page, elements: edge === 'front' ? [...rest, item] : [item, ...rest] }
}
