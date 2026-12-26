import { useEffect, useRef, useState, type PointerEvent } from 'react'
import { bounds, enclosed, members, pickedIds, translate, type Box } from './layerActions'
import { clamp, type Page, type Layer } from './protoData'
import { onPage, type XY } from './placement'
import { transferLayers, type BoardTransfer } from './boardTransfer'
import { expanded } from './layerOrder'

type Drag = {
  pointer: number
  page: Page
  initial: string[]
  ids: string[]
  start: XY
  at: XY
  sheet: HTMLElement
  kind: 'move' | 'resize' | 'marquee'
  add: boolean
  scale: number
  pages: Page[]
  stage: HTMLElement
  crossed?: boolean
  frame?: number
}
type Options = {
  page: Page
  pages: Page[]
  focus: (id: string) => void
  transfer: (result: BoardTransfer | string) => void
  ids: string[]
  enabled: boolean
  marquee: boolean
  choose: (ids: string[]) => void
  commit: (page: Page) => void
  selectable: (layer: Layer) => boolean
  finish: () => void
}
export function useBoardGesture({
  page: active,
  pages,
  focus,
  transfer,
  ids: selected,
  enabled,
  marquee,
  choose,
  commit,
  selectable,
  finish,
}: Options) {
  const drag = useRef<Drag | undefined>(undefined)
  const [preview, draw] = useState<Page>()
  const [box, outline] = useState<Box>()
  const [drop, highlight] = useState<{ id: string; result: BoardTransfer | string }>()
  function cancel() {
    if (drag.current?.frame) cancelAnimationFrame(drag.current.frame)
    drag.current = undefined
    highlight(undefined)
    draw(undefined)
    outline(undefined)
  }
  useEffect(() => {
    const escape = (e: KeyboardEvent) => {
      if (!drag.current || e.key !== 'Escape') return
      e.preventDefault()
      choose(drag.current.initial)
      cancel()
    }
    window.addEventListener('keydown', escape, true)
    window.addEventListener('blur', cancel)
    return () => {
      window.removeEventListener('keydown', escape, true)
      window.removeEventListener('blur', cancel)
    }
  })
  // A remote revision, mode switch or page change cancels the preview.
  useEffect(() => {
    if (!enabled || drag.current?.page !== active || drag.current?.pages !== pages) cancel()
  }, [active, pages, enabled])
  useEffect(
    () => () => {
      if (drag.current?.frame) cancelAnimationFrame(drag.current.frame)
      drag.current = undefined
    },
    [],
  )
  function start(e: PointerEvent<HTMLDivElement>) {
    if (
      !enabled ||
      !e.isPrimary ||
      e.button !== 0 ||
      (e.ctrlKey && /Mac|iPhone|iPad/.test(navigator.platform))
    )
      return false
    const target = e.target as HTMLElement
    const resize = !!target.closest('.fp-resize')
    if (!resize && target.closest('button,input,textarea,select,.fp-place')) return false
    const sheet = target.closest<HTMLElement>('.fp-sheet')
    const page = pages.find((p) => p.id === sheet?.dataset.page)
    if (!sheet || !page) return false
    const ids = page === active ? selected : []
    if (page !== active) focus(page.id)
    const rect = sheet.getBoundingClientRect()
    const start = { x: e.clientX, y: e.clientY }
    const at = onPage(page, rect, start)
    const add = e.shiftKey || e.metaKey || e.ctrlKey
    const layer = target.closest<HTMLElement>('[data-layer]')
    const id = layer?.dataset.layer
    const hit = id && page.elements.find((l) => l.id === id)
    // Full-bleed backgrounds would otherwise consume every empty-space drag.
    const background =
      hit &&
      (hit.type === 'rect' || hit.type === 'image') &&
      !hit.x &&
      !hit.y &&
      hit.w >= page.width &&
      hit.h >= page.height &&
      !e.altKey &&
      !ids.includes(hit.id)
    let next = ids
    let kind: Drag['kind'] = 'marquee'
    if (resize && ids.length === 1) kind = 'resize'
    else if (!marquee && id && !background) {
      if (add || !ids.includes(id) || e.altKey) next = pickedIds(page, ids, id, add, e.altKey)
      choose(next)
      if (add && !next.includes(id)) return true
      kind = 'move'
    } else if (!marquee && !add && ids.length > 1 && sheet.contains(target)) {
      const b = bounds(members(page, ids))
      if (at.x >= b.x && at.x <= b.x + b.w && at.y >= b.y && at.y <= b.y + b.h) kind = 'move'
    }
    if (kind === 'marquee') {
      if (!add) choose([])
    } else if (members(page, next).some((l) => l.locked)) return true
    const handle = resize ? target : (layer ?? e.currentTarget)
    handle.setPointerCapture(e.pointerId)
    drag.current = {
      pointer: e.pointerId,
      initial: ids,
      page,
      pages,
      stage: e.currentTarget,
      ids: next,
      kind,
      at,
      start,
      sheet,
      add,
      scale: rect.width / page.width,
    }
    return true
  }
  function move(e: Pick<PointerEvent<HTMLDivElement>, 'pointerId' | 'clientX' | 'clientY'>, done = false) {
    const d = drag.current
    if (!d || d.pointer !== e.pointerId) return
    if (d.frame) cancelAnimationFrame(d.frame)
    if (!enabled || d.page !== active || d.pages !== pages || !d.sheet.isConnected) {
      cancel()
      return
    }
    const page = d.page
    const rect = d.sheet.getBoundingClientRect()
    const dx = e.clientX - rect.left - d.at.x * d.scale,
      dy = e.clientY - rect.top - d.at.y * d.scale
    if (d.kind === 'marquee') {
      const at = onPage(page, d.sheet.getBoundingClientRect(), { x: e.clientX, y: e.clientY })
      const box = {
        x: Math.min(d.at.x, at.x),
        y: Math.min(d.at.y, at.y),
        w: Math.abs(at.x - d.at.x),
        h: Math.abs(at.y - d.at.y),
      }
      const hits = box.w && box.h ? enclosed(page, box, selectable) : []
      choose(d.add ? [...new Set([...d.initial, ...hits])] : hits)
      if (done) {
        cancel()
        finish()
      } else outline(box)
      return
    }
    const items = members(page, d.ids)
    let next = page
    if (Math.hypot(e.clientX - d.start.x, e.clientY - d.start.y) >= 2) {
      if (d.kind === 'move' && pages.length > 1) {
        const viewport = d.stage.getBoundingClientRect()
        const { clientX: x, clientY: y, pointerId } = e
        if (!done && x >= viewport.left && x <= viewport.right && y >= viewport.top && y <= viewport.bottom) {
          const speed = (distance: number) => Math.min(18, Math.max(0, (32 - distance) / 2))
          const left = speed(viewport.right - x) - speed(x - viewport.left)
          const top = speed(viewport.bottom - y) - speed(y - viewport.top)
          if (left || top)
            d.frame = requestAnimationFrame(() => {
              if (drag.current !== d) return
              const { scrollLeft, scrollTop } = d.stage
              d.stage.scrollBy(left, top)
              if (scrollLeft !== d.stage.scrollLeft || scrollTop !== d.stage.scrollTop)
                move({ clientX: x, clientY: y, pointerId })
            })
        }
        const sheet = document.elementFromPoint(x, y)?.closest<HTMLElement>('.fp-sheet')
        const target = sheet && d.stage.contains(sheet) && pages.find((p) => p.id === sheet.dataset.page)
        if (sheet && target && target !== page) {
          const b = bounds(members(page, expanded(page, d.ids)))
          const at = onPage(target, sheet.getBoundingClientRect(), { x, y })
          const result = transferLayers(page, target, d.ids, {
            x: at.x - d.at.x + b.x,
            y: at.y - d.at.y + b.y,
          })
          d.crossed = true
          if (done) {
            cancel()
            transfer(result)
          } else {
            draw(undefined)
            highlight({ id: target.id, result })
          }
          return
        }
        highlight(undefined)
        if (d.crossed && target !== page) {
          if (done) cancel()
          else draw(undefined)
          return
        }
      }
      if (d.kind === 'resize' && items.length === 1) {
        const l = items[0]
        const resized = {
          ...l,
          w: clamp(l.w + dx / d.scale, 1, page.width - l.x),
          h: clamp(l.h + dy / d.scale, 1, page.height - l.y),
        }
        if (resized.w !== l.w || resized.h !== l.h)
          next = { ...page, elements: page.elements.map((item) => (item === l ? resized : item)) }
      } else next = translate(page, items, dx / d.scale, dy / d.scale)
    }
    if (done) {
      cancel()
      if (next !== page) commit(next)
    } else draw(next)
  }
  return { start, move, cancel, box, preview, drop }
}
