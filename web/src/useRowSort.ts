import {
  useCallback,
  useLayoutEffect,
  useRef,
  type PointerEvent as ReactPointerEvent,
  type MouseEvent,
} from 'react'
import { dropEdge, edgeScroll, type Edge } from './rowSort'
import './row-sort.css'

type Options = {
  id: string
  label?: string
  disabled: boolean
  onDrop: (target: string, edge: Edge) => void
}

type Marker = { row: HTMLElement; edge: Edge }

function scroller(list: HTMLElement) {
  for (let el: HTMLElement | null = list; el; el = el.parentElement) {
    if (el.scrollHeight > el.clientHeight && /auto|scroll/.test(getComputedStyle(el).overflowY)) return el
  }
}

// Query the current DOM rather than remembering row indices for the duration
// of a drag. The list may have been filtered, scrolled or reordered remotely.
function markerAt(list: HTMLElement, source: HTMLElement, x: number, y: number): Marker | undefined {
  const hit = document.elementFromPoint(x, y)
  if (!hit || !list.contains(hit)) return
  const row =
    hit.closest<HTMLElement>('[data-sort-row]') ??
    Array.from(list.querySelectorAll<HTMLElement>(':scope > [data-sort-row]'))
      .reverse()
      .find((r) => r.getBoundingClientRect().top <= y) ??
    list.querySelector<HTMLElement>('[data-sort-row]')
  if (!row || row === source || row.parentElement !== list) return
  if (row.dataset.selected === 'true' && source.dataset.selected === 'true') return
  let first = row,
    last = row
  const group = row.dataset.sortGroup
  if (group) {
    if (group === source.dataset.sortGroup) return
    for (const member of list.querySelectorAll<HTMLElement>(':scope > [data-sort-group]')) {
      if (member.dataset.sortGroup !== group) continue
      if (first.compareDocumentPosition(member) & Node.DOCUMENT_POSITION_PRECEDING) first = member
      last = member
    }
  }
  const edge = dropEdge(
    y,
    first.getBoundingClientRect().top,
    last.getBoundingClientRect().bottom,
    !!(source.compareDocumentPosition(first) & Node.DOCUMENT_POSITION_FOLLOWING),
  )
  return { row: edge === 'before' ? first : last, edge }
}

export function useRowSort({ id, label, disabled, onDrop }: Options) {
  const pending = useRef<(() => void) | undefined>(undefined)
  const suppress = useRef(false)
  const commit = useRef(onDrop)
  useLayoutEffect(() => {
    commit.current = onDrop
  })
  useLayoutEffect(() => () => pending.current?.(), [id, disabled])

  // The browser decides whether touchmove may cancel scrolling at touchstart,
  // before the long-press timer fires. Register the listener on mount.
  const attach = useCallback(
    (row: HTMLDivElement | null) => {
      if (!row || disabled) return
      const hold = (e: TouchEvent) => {
        if (pending.current && suppress.current && e.cancelable) e.preventDefault()
      }
      row.addEventListener('touchmove', hold, { passive: false })
      return () => row.removeEventListener('touchmove', hold)
    },
    [disabled],
  )
  function start(event: ReactPointerEvent<HTMLElement>) {
    if (!event.isPrimary || event.button !== 0 || pending.current || event.defaultPrevented) return
    suppress.current = false
    if (disabled || event.ctrlKey || event.shiftKey || event.metaKey || event.altKey) return
    const handle = event.currentTarget
    const source = handle.closest<HTMLElement>('[data-sort-row]')!
    const list = source.parentElement!
    const { clientX: startX, clientY: startY, pointerId } = event
    const touch = event.pointerType === 'touch'
    const controller = new AbortController()
    const options = { signal: controller.signal, capture: true }
    let ghost: HTMLElement | undefined, marker: Marker | undefined
    let timer = 0,
      frame = 0,
      x = startX,
      y = startY
    let scroll: HTMLElement | undefined

    function paint() {
      if (!ghost) return
      const left = Math.max(4, Math.min(x + 14, window.innerWidth - ghost.offsetWidth - 6))
      const top = Math.max(4, Math.min(y + 14, window.innerHeight - ghost.offsetHeight - 6))
      ghost.style.transform = 'translate(' + left + 'px,' + top + 'px)'
      const next = markerAt(list, source, x, y)
      if (next?.row === marker?.row && next?.edge === marker?.edge) return
      marker?.row.removeAttribute('data-sort-edge')
      marker = next
      if (marker) marker.row.dataset.sortEdge = marker.edge
    }
    function tick() {
      if (!scroll) return
      const box = scroll.getBoundingClientRect()
      if (x >= box.left && x <= box.right) {
        const speed = edgeScroll(y, box.top, box.bottom)
        if (speed) {
          scroll.scrollTop += speed
          paint()
        }
      }
      frame = requestAnimationFrame(tick)
    }
    function activate() {
      suppress.current = true
      ghost = document.createElement('div')
      ghost.className = 'row-sort-preview'
      ghost.setAttribute('aria-hidden', 'true')
      ghost.textContent = label || handle.innerText
      const root = document.fullscreenElement ?? document.body
      root.append(ghost)
      scroll = scroller(list)
      source.dataset.sortSource = ''
      paint()
      if (scroll) frame = requestAnimationFrame(tick)
    }
    function cancel() {
      pending.current = undefined
      controller.abort()
      clearTimeout(timer)
      cancelAnimationFrame(frame)
      marker?.row.removeAttribute('data-sort-edge')
      source.removeAttribute('data-sort-source')
      ghost?.remove()
      if (handle.hasPointerCapture(pointerId)) handle.releasePointerCapture(pointerId)
    }
    function move(e: PointerEvent) {
      if (e.pointerId !== pointerId) return
      x = e.clientX
      y = e.clientY
      if (ghost) paint()
      else if (Math.hypot(x - startX, y - startY) >= (touch ? 8 : 5)) {
        // Keep a quick swipe as native scrolling. A hold lifts the row.
        if (touch) {
          suppress.current = true
          cancel()
        } else activate()
      }
    }
    function finish(e: PointerEvent) {
      if (e.pointerId !== pointerId) return
      const drop = ghost && markerAt(list, source, e.clientX, e.clientY)
      cancel()
      const target = drop?.row.dataset.sortRow
      if (target && drop) commit.current(target, drop.edge)
    }
    handle.setPointerCapture(pointerId)
    pending.current = cancel
    handle.addEventListener('pointermove', move, options)
    handle.addEventListener('pointerup', finish, options)
    handle.addEventListener('pointercancel', cancel, options)
    handle.addEventListener('lostpointercapture', cancel, options)
    // Changing focus from the previous row also fires a capturing blur.
    // Only cancel when the browser window itself loses focus.
    window.addEventListener('blur', cancel, { signal: controller.signal })
    window.addEventListener(
      'keydown',
      (e) => {
        if (e.key !== 'Escape') return
        e.preventDefault()
        e.stopPropagation()
        suppress.current = true
        cancel()
      },
      options,
    )
    if (touch) timer = window.setTimeout(activate, 260)
  }
  function blockClick(event: MouseEvent) {
    if (!suppress.current || !event.detail) return
    event.preventDefault()
    event.stopPropagation()
  }
  return {
    row: { 'data-sort-row': id, ref: attach },
    handle: {
      'data-sort-handle': disabled ? undefined : '',
      onPointerDown: start,
      onDragStart: (e: MouseEvent) => e.preventDefault(),
      onClickCapture: blockClick,
      onDoubleClickCapture: blockClick,
      onContextMenuCapture: (e: MouseEvent) => {
        if (!suppress.current || !pending.current) return
        e.preventDefault()
        e.stopPropagation()
      },
    },
  }
}
