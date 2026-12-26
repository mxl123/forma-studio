import { useEffectEvent, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import { ChevronLeft, ChevronRight, type LucideIcon } from 'lucide-react'
import { navigateMenu } from './menuKeys'
import { menuAxis } from './menuPlacement'
import './canvas-menu.css'

export type CanvasMenuItem = {
  label: string
  icon?: LucideIcon
  detail?: string
  shortcut?: string
  disabled?: boolean
  danger?: boolean
  keepOpen?: boolean
} & (
  | { action: () => void; choices?: never }
  | { choices: () => { label: string; detail: string; action: () => void }[]; action?: never }
)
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
  const [choosing, setChoosing] = useState<string>()
  const parent = items.find((item) => item?.choices && !item.disabled && item.label === choosing)
  const submenu = parent?.label
  const backTo = useRef<HTMLButtonElement>(null)
  const visible: Props['items'] = parent?.choices
    ? [
        { label: parent.label, icon: ChevronLeft, keepOpen: true, action: () => setChoosing(undefined) },
        ...parent.choices(),
      ]
    : items
  useLayoutEffect(() => {
    const menu = root.current!
    const previous = trigger ?? document.activeElement
    const view = window.visualViewport
    // The top layer escapes the canvas overflow clip, including in native fullscreen.
    menu.showPopover?.()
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
  useLayoutEffect(() => {
    const menu = root.current!
    const view = window.visualViewport
    const width = view?.width ?? document.documentElement.clientWidth
    const height = view?.height ?? document.documentElement.clientHeight
    menu.style.maxWidth = Math.max(0, width - 16) + 'px'
    menu.style.maxHeight = Math.max(0, Math.min(height - 16, submenu ? 400 : height)) + 'px'
    menu.style.left =
      menuAxis(x, menu.offsetWidth, view?.offsetLeft ?? 0, width, submenu ? menu.offsetLeft : undefined) +
      'px'
    menu.style.top =
      menuAxis(y, menu.offsetHeight, view?.offsetTop ?? 0, height, submenu ? menu.offsetTop : undefined) +
      'px'
    menu.scrollTop = 0
    if (!submenu && backTo.current?.isConnected && !backTo.current.disabled) {
      backTo.current.focus()
      backTo.current = null
      return
    }
    // The first button in a choice list goes back. Focus the first destination.
    const first = menu.querySelectorAll<HTMLButtonElement>('button:enabled')[submenu ? 1 : 0] ?? menu
    first.focus({ preventScroll: true })
  }, [x, y, trigger, submenu])
  function navigate(e: KeyboardEvent<HTMLDivElement>) {
    if (e.key === 'Tab' || e.metaKey || e.ctrlKey) {
      close()
      return
    }
    // Canvas shortcuts must not move a selected layer while navigating its menu.
    e.stopPropagation()
    if (submenu && (e.key === 'ArrowLeft' || e.key === 'Escape')) {
      e.preventDefault()
      setChoosing(undefined)
      return
    }
    if (
      e.key === 'ArrowRight' &&
      e.target instanceof HTMLButtonElement &&
      e.target.matches('[aria-haspopup="menu"]')
    ) {
      e.preventDefault()
      e.target.click()
      return
    }
    if (e.key === 'Escape') {
      e.preventDefault()
      close()
      return
    }
    navigateMenu(e)
  }
  return (
    <div
      ref={root}
      popover="manual"
      role="menu"
      aria-label={submenu ?? label}
      data-choices={submenu ? '' : undefined}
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
      {visible.map((item, i) => {
        if (!item)
          return visible[i - 1] && visible.slice(i + 1).some(Boolean) ? (
            <div role="separator" key={i} />
          ) : null
        const Icon = item.icon
        return (
          <button
            key={item.label}
            type="button"
            role="menuitem"
            tabIndex={-1}
            disabled={item.disabled}
            aria-haspopup={item.choices ? 'menu' : undefined}
            aria-label={submenu && i === 0 ? '返回' + label : undefined}
            title={item.detail ? item.label : undefined}
            data-danger={item.danger || undefined}
            onPointerMove={(e) => {
              if (e.pointerType === 'mouse' && e.currentTarget !== document.activeElement)
                e.currentTarget.focus({ preventScroll: true })
            }}
            onClick={(e) => {
              if (item.choices) {
                backTo.current = e.currentTarget
                setChoosing(item.label)
                return
              }
              if (!item.keepOpen) close()
              item.action()
            }}
          >
            {Icon && <Icon size={16} strokeWidth={1.75} aria-hidden="true" />}
            <span className={item.detail ? 'truncate' : undefined}>{item.label}</span>
            {item.choices && <ChevronRight size={15} aria-hidden="true" />}
            {item.detail && <small>{item.detail}</small>}
            {item.shortcut && <kbd aria-hidden="true">{item.shortcut}</kbd>}
          </button>
        )
      })}
    </div>
  )
}
