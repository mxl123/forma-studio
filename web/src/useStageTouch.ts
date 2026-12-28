import { useLayoutEffect, useRef, type MouseEvent, type PointerEvent } from 'react'
import { flushSync } from 'react-dom'
import { anchorDelta, pinchFrame, pinchScale } from './stageTouch'

type Point = { x: number; y: number }
type Pinch = {
  sheet: HTMLElement
  bounds: DOMRect
  start: ReturnType<typeof pinchFrame>
  scale: number
}
type State = {
  fingers: Map<number, Point>
  pinch?: Pinch
  frame?: number
  claimed?: boolean
  cancelPress?: () => void
}
type Options = {
  scale: number
  fit?: number
  swipe: boolean
  setScale: (value: number | null) => void
  cancel: () => void
  panBy?: (dx: number, dy: number) => void
}

export function useStageTouch({ scale, fit, swipe, setScale, cancel, panBy }: Options) {
  const state = useRef<State>({ fingers: new Map() })
  useLayoutEffect(() => {
    function reset() {
      const s = state.current
      if (s.frame) cancelAnimationFrame(s.frame)
      s.frame = s.pinch = undefined
      s.cancelPress = undefined
      s.fingers.clear()
    }
    window.addEventListener('blur', reset)
    return () => {
      window.removeEventListener('blur', reset)
      reset()
    }
  }, [])

  function pan(el: HTMLElement, dx: number, dy: number) {
    if (panBy) panBy(dx, dy)
    else el.scrollBy(dx, dy)
  }

  function update(el: HTMLElement) {
    const s = state.current
    s.frame = undefined
    const p = s.pinch
    if (!p?.sheet.isConnected || s.fingers.size !== 2) return
    const [a, b] = s.fingers.values()
    const at = pinchFrame(a, b)
    const next = pinchScale(p.scale, p.start.span, at.span, fit)
    // Commit at most once per display frame, before reading the new layout.
    if (next !== scale) flushSync(() => setScale(next === fit ? null : next))
    const delta = anchorDelta(p.bounds, p.sheet.getBoundingClientRect(), p.start, at)
    pan(el, delta.x, delta.y)
  }

  function claim(e: PointerEvent<HTMLDivElement>) {
    const s = state.current
    if (s.claimed) return
    s.claimed = true
    s.cancelPress?.()
    s.cancelPress = undefined
    // Transfer capture from resize handles, wiring and placement surfaces.
    for (const id of s.fingers.keys()) e.currentTarget.setPointerCapture(id)
  }

  function down(e: PointerEvent<HTMLDivElement>) {
    const s = state.current
    if (!s.fingers.size) s.claimed = false
    if (e.pointerType !== 'touch') return
    s.fingers.set(e.pointerId, { x: e.clientX, y: e.clientY })
    if (s.fingers.size === 1) {
      // Capture the selection before the first finger can start editing.
      s.cancelPress = cancel
      return
    }
    e.stopPropagation()
    e.preventDefault()
    const el = e.currentTarget
    if (s.claimed) el.setPointerCapture(e.pointerId)
    else claim(e)
    if (s.fingers.size !== 2) return
    const [a, b] = s.fingers.values()
    const start = pinchFrame(a, b)
    const hit = document.elementFromPoint(start.x, start.y)?.closest<HTMLElement>('.fp-sheet')
    const sheet =
      hit && el.contains(hit) ? hit : el.querySelector<HTMLElement>('.fp-frame[data-active] .fp-sheet')
    if (!sheet) return
    const bounds = sheet.getBoundingClientRect()
    if (bounds.width && bounds.height) s.pinch = { sheet, bounds, start, scale }
  }

  function move(e: PointerEvent<HTMLDivElement>) {
    const s = state.current
    const prev = s.fingers.get(e.pointerId)
    if (!prev) return
    const el = e.currentTarget
    const dx = prev.x - e.clientX
    const dy = prev.y - e.clientY
    if (!s.claimed && swipe && Math.hypot(dx, dy) < 5) return
    s.fingers.set(e.pointerId, { x: e.clientX, y: e.clientY })
    if (!s.claimed && !swipe) return
    e.stopPropagation()
    claim(e)
    if (s.fingers.size === 2 && !s.frame) s.frame = requestAnimationFrame(() => update(el))
    if (s.fingers.size === 1) {
      // Scroll offsets may round to whole CSS pixels. Keep the fractional travel.
      const x = Math.round(dx)
      const y = Math.round(dy)
      s.fingers.set(e.pointerId, { x: prev.x - x, y: prev.y - y })
      pan(el, x, y)
    }
  }

  function end(e: PointerEvent<HTMLDivElement>) {
    const s = state.current
    if (!s.fingers.has(e.pointerId)) return
    if (s.claimed) e.stopPropagation()
    if (s.frame) {
      cancelAnimationFrame(s.frame)
      s.frame = undefined
      if (e.type === 'pointerup') update(e.currentTarget)
    }
    s.fingers.delete(e.pointerId)
    if (!s.fingers.size) s.cancelPress = undefined
    // After lifting one finger, allow panning but never resume the original tap.
    if (s.fingers.size < 2) s.pinch = undefined
  }

  function click(e: MouseEvent<HTMLDivElement>) {
    if (state.current.claimed && e.detail) {
      e.preventDefault()
      e.stopPropagation()
    }
  }

  function lost(e: PointerEvent<HTMLDivElement>) {
    if (e.target === e.currentTarget && !e.currentTarget.hasPointerCapture(e.pointerId)) end(e)
  }

  return { down, move, end, click, lost }
}
