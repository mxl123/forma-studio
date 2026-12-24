import { useLayoutEffect, useRef, useState, type PointerEvent } from 'react'
import { Zap } from 'lucide-react'
import type { Layer, Page } from './protoData'

type Props = {
  page: Page
  pages: Page[]
  selected: Layer
  scale: number
  active: boolean
  start: () => void
  connect: (id: string) => void
}
type Point = { x: number; y: number }
type Drag = Point & {
  pointer: number
  frame?: number
  target?: HTMLElement
  origin: Point
  moved: boolean
  originalLink?: string
}
type Route = { from: Point; to?: Point; name?: string; left: boolean }

export function Wiring({ page, pages, selected, scale, active, start, connect }: Props) {
  const overlay = useRef<HTMLDivElement>(null)
  const drag = useRef<Drag | null>(null)
  const [route, setRoute] = useState<Route>()
  function targetAt(x: number, y: number) {
    const node = document.elementsFromPoint(x, y).find((el) => el.hasAttribute('data-wire-page')) as
      HTMLElement | undefined
    const id = node?.dataset.wirePage
    return id && id !== page.id && pages.some((p) => p.id === id) ? node : undefined
  }
  // Work in content coordinates, so the handle and curve stay anchored while
  // scrolling. Do not keep a second copy of the responsive board layout.
  function draw() {
    const plane = overlay.current
    if (!plane) return
    const box = plane.getBoundingClientRect()
    const sheet = (id: string) =>
      plane.parentElement
        ?.querySelector<HTMLElement>('[data-page="' + CSS.escape(id) + '"]')
        ?.getBoundingClientRect()
    const source = sheet(page.id)
    if (!source) return
    const d = drag.current
    let id = active ? selected.link : undefined
    if (d?.moved) {
      const node = targetAt(d.x, d.y)
      if (node !== d.target) {
        d.target?.removeAttribute('data-wire-hover')
        d.target = node
        node?.setAttribute('data-wire-hover', '')
      }
      id = node?.dataset.wirePage
    }
    const dest = id && sheet(id)
    const tx = dest ? dest.left : d?.moved ? d.x : undefined
    const left = tx !== undefined ? tx < source.left : page === pages.at(-1)
    const from = {
      x: source.left - box.left + (selected.x + (left ? 0 : selected.w)) * scale + (left ? -12 : 12),
      y: source.top - box.top + (selected.y + selected.h / 2) * scale,
    }
    const to = dest
      ? { x: (left ? dest.right + 4 : dest.left - 4) - box.left, y: dest.top + dest.height / 2 - box.top }
      : d?.moved
        ? { x: d.x - box.left, y: d.y - box.top }
        : undefined
    setRoute({ from, to, left, name: d?.moved && id ? pages.find((p) => p.id === id)?.name : undefined })
  }
  function cancel() {
    const d = drag.current
    if (!d) return
    d.target?.removeAttribute('data-wire-hover')
    if (d.frame !== undefined) cancelAnimationFrame(d.frame)
    drag.current = null
  }
  useLayoutEffect(() => {
    draw()
    const observer = new ResizeObserver(draw)
    observer.observe(overlay.current!)
    return () => observer.disconnect()
  }, [selected, page, pages, scale, active])
  const redraw = useRef(draw)
  useLayoutEffect(() => {
    redraw.current = draw
  })
  useLayoutEffect(() => {
    function escape(e: KeyboardEvent) {
      if (e.key === 'Escape' && drag.current) {
        e.preventDefault()
        cancel()
        redraw.current()
      }
    }
    const blur = () => {
      cancel()
      redraw.current()
    }
    window.addEventListener('keydown', escape, true)
    window.addEventListener('blur', blur)
    return () => {
      window.removeEventListener('keydown', escape, true)
      window.removeEventListener('blur', blur)
      cancel()
    }
  }, [])
  function edgeScroll() {
    const d = drag.current
    const stage = overlay.current?.closest<HTMLElement>('.fp-stage')
    if (!stage || !d?.moved) return
    const rect = stage.getBoundingClientRect()
    const speed = (n: number, limit: number) =>
      n < 0 || n > limit
        ? 0
        : n < 38
          ? -Math.ceil((38 - n) / 3)
          : n > limit - 38
            ? Math.ceil((n - limit + 38) / 3)
            : 0
    const dx = speed(d.x - rect.left, rect.width),
      dy = speed(d.y - rect.top, rect.height)
    if (dx || dy) {
      stage.scrollBy(dx, dy)
      redraw.current()
    }
    d.frame = requestAnimationFrame(edgeScroll)
  }
  function move(e: PointerEvent<HTMLButtonElement>) {
    const d = drag.current
    if (!d || d.pointer !== e.pointerId) return
    d.x = e.clientX
    d.y = e.clientY
    if (!d.moved && Math.hypot(d.x - d.origin.x, d.y - d.origin.y) >= 4) {
      d.moved = true
      d.frame = requestAnimationFrame(edgeScroll)
    }
    if (d.moved) draw()
  }
  const a = route?.from,
    b = route?.to
  const bend = a && b ? (route?.left ? -1 : 1) * Math.max(22, Math.abs(b.x - a.x) * 0.47) : 0
  return (
    <div ref={overlay} className="fp-wire-plane">
      {a && b && (
        <svg width="100%" height="100%" aria-hidden="true">
          <path d={['M', a.x, a.y, 'C', a.x + bend, a.y, b.x - bend, b.y, b.x, b.y].join(' ')} />
          <path
            d={
              'M' +
              (b.x + (bend > 0 ? -8 : 8)) +
              ' ' +
              (b.y - 5) +
              'L' +
              b.x +
              ' ' +
              b.y +
              'l' +
              (bend > 0 ? -8 : 8) +
              ' 5'
            }
          />
        </svg>
      )}
      {a && (
        <button
          type="button"
          title="拖动闪电到目标画板或左侧页面，也可点击设置跳转"
          aria-label="拖动连线到目标画板"
          className="fp-bolt"
          style={{ left: a.x, top: a.y }}
          onPointerDown={(e) => {
            if (e.button !== 0 || drag.current) return
            e.stopPropagation()
            e.currentTarget.setPointerCapture(e.pointerId)
            const origin = { x: e.clientX, y: e.clientY }
            drag.current = {
              ...origin,
              origin,
              pointer: e.pointerId,
              moved: false,
              originalLink: selected.link,
            }
            if (!active) start()
          }}
          onPointerMove={move}
          onPointerUp={(e) => {
            const d = drag.current
            if (!d || d.pointer !== e.pointerId) return
            const id = targetAt(e.clientX, e.clientY)?.dataset.wirePage
            cancel()
            if (id && d.moved && d.originalLink === selected.link) connect(id)
            draw()
          }}
          onPointerCancel={() => {
            cancel()
            draw()
          }}
          onLostPointerCapture={() => {
            if (drag.current) {
              cancel()
              draw()
            }
          }}
          onClick={(e) => {
            e.stopPropagation()
            if (!active) start()
          }}
        >
          <Zap size={15} fill="currentColor" />
        </button>
      )}
      {route?.name && drag.current && (
        <span style={{ left: drag.current.x, top: drag.current.y }}>{route.name}</span>
      )}
    </div>
  )
}
