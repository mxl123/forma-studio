import { useEffectEvent, useLayoutEffect, useRef, type KeyboardEvent } from 'react'
import type { LucideIcon } from 'lucide-react'
import { menuAxis } from './menuPlacement'
import './canvas-menu.css'

export type CanvasMenuItem = {
  label: string
  icon: LucideIcon
  action: () => void
  shortcut?: string
  disabled?: boolean
  danger?: boolean
  keepOpen?: boolean
}
type Props = {
  trigger?: HTMLButtonElement
  label?: string
  x: number
  y: number
  items: (CanvasMenuItem | null)[]
  close: () => void
}

export function CanvasMenu({ x, y, items, close, trigger, label = '画板快捷操作' }: Props) {
  const root = useRef<HTMLDivElement>(null)
  const dismiss = useEffectEvent(close)
  useLayoutEffect(() => {
    const menu = root.current!
    const previous = trigger ?? document.activeElement
    const view = window.visualViewport
    const width = view?.width ?? document.documentElement.clientWidth
    const height = view?.height ?? document.documentElement.clientHeight
    // The top layer escapes the canvas overflow clip, including in native fullscreen.
    menu.style.maxWidth = Math.max(0, width - 16) + 'px'
    menu.style.maxHeight = Math.max(0, height - 16) + 'px'
    menu.showPopover?.()
    menu.style.left = menuAxis(x, menu.offsetWidth, view?.offsetLeft ?? 0, width) + 'px'
    menu.style.top = menuAxis(y, menu.offsetHeight, view?.offsetTop ?? 0, height) + 'px'
    const first = menu.querySelector<HTMLButtonElement>('button:enabled') ?? menu
    first.focus({ preventScroll: true })
    function outside(e: Event) {
      // Zoom scrolls the artboard, but the invoking toolbar stays in place.
      if (trigger && e.type === 'scroll' && e.target instanceof Element && !e.target.contains(trigger)) return
      if (trigger && (e.type === 'pointerdown' || e.type === 'focusin') && e.composedPath().includes(trigger))
        return
      if (!e.composedPath().includes(menu)) dismiss()
    }
    const events = ['pointerdown', 'focusin', 'scroll', 'resize', 'fullscreenchange']
    for (const event of events) window.addEventListener(event, outside, true)
    window.addEventListener('blur', outside)
    view?.addEventListener('scroll', outside)
    view?.addEventListener('resize', outside)
    return () => {
      for (const event of events) window.removeEventListener(event, outside, true)
      window.removeEventListener('blur', outside)
      view?.removeEventListener('scroll', outside)
      view?.removeEventListener('resize', outside)
      const restore = menu.contains(document.activeElement)
      menu.hidePopover?.()
      if (restore && previous instanceof HTMLElement && previous.isConnected)
        previous.focus({ preventScroll: true })
    }
  }, [x, y, trigger])
  function navigate(e: KeyboardEvent<HTMLDivElement>) {
    if (e.key === 'Tab' || e.metaKey || e.ctrlKey) {
      close()
      return
    }
    // Canvas shortcuts must not move a selected layer while navigating its menu.
    e.stopPropagation()
    if (e.key === 'Escape') {
      e.preventDefault()
      close()
      return
    }
    if (!['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(e.key)) return
    e.preventDefault()
    const nodes = [...e.currentTarget.querySelectorAll<HTMLButtonElement>('button:enabled')]
    if (!nodes.length) return
    const current = nodes.findIndex((node) => node === document.activeElement)
    let index = current + (e.key === 'ArrowUp' ? -1 : 1)
    if (e.key === 'Home') index = 0
    if (e.key === 'End') index = nodes.length - 1
    nodes[(index + nodes.length) % nodes.length].focus()
  }
  return (
    <div
      ref={root}
      popover="manual"
      role="menu"
      aria-label={label}
      className="fp-canvas-menu"
      tabIndex={-1}
      onKeyDown={navigate}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      onContextMenu={(e) => {
        e.preventDefault()
        e.stopPropagation()
      }}
    >
      {items.map((item, i) => {
        if (!item)
          return items[i - 1] && items.slice(i + 1).some(Boolean) ? <div role="separator" key={i} /> : null
        const Icon = item.icon
        return (
          <button
            key={item.label}
            type="button"
            role="menuitem"
            tabIndex={-1}
            disabled={item.disabled}
            data-danger={item.danger || undefined}
            onPointerMove={(e) => {
              if (e.pointerType === 'mouse' && e.currentTarget !== document.activeElement)
                e.currentTarget.focus({ preventScroll: true })
            }}
            onClick={() => {
              if (!item.keepOpen) close()
              item.action()
            }}
          >
            <Icon size={16} strokeWidth={1.75} aria-hidden="true" />
            <span>{item.label}</span>
            {item.shortcut && <kbd aria-hidden="true">{item.shortcut}</kbd>}
          </button>
        )
      })}
    </div>
  )
}
