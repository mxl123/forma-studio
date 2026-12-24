import {
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
} from 'react'
import { ChevronDown, Search, X } from 'lucide-react'
import { icons } from './protoArtboard'
import { iconGesture, iconLabel, matchingIcons, type IconName } from './iconCatalog'
import './icon-palette.css'

type Props = {
  anchor: HTMLElement
  scope: HTMLElement
  choose: (icon: string) => void
  drop: (icon: string, clientX: number, clientY: number) => boolean
  close: () => void
}

type Pick = {
  id: number
  name: IconName
  x: number
  y: number
  time: number
  scrollTop: number
  mode: 'pending' | 'drag' | 'scroll'
}

type GridProps = {
  choose: Props['choose']
  current?: IconName
  drag?: {
    start: (event: PointerEvent<HTMLButtonElement>, name: IconName) => void
    move: (event: PointerEvent<HTMLButtonElement>) => void
    finish: (event: PointerEvent<HTMLButtonElement>) => void
    cancel: () => void
  }
  close?: () => void
}

function IconGrid({ current, choose, drag, close }: GridProps) {
  const [search, query] = useState('')
  const results = matchingIcons(search)
  const grid = useRef<HTMLDivElement>(null)
  const [active, focus] = useState(current)
  const tabStop = active && results.includes(active) ? active : results[0]

  function key(e: KeyboardEvent<HTMLDivElement>) {
    if (e.nativeEvent.isComposing || !grid.current || !results.length) return
    const fromSearch = e.target instanceof HTMLInputElement
    if (!fromSearch && e.key !== 'Escape') e.stopPropagation()
    if (fromSearch && e.key === 'Enter') {
      e.preventDefault()
      choose(results[0])
      return
    }
    if (fromSearch && e.key !== 'ArrowDown') return
    if (!['ArrowLeft', 'ArrowRight', 'ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return
    const columns = getComputedStyle(grid.current).gridTemplateColumns.split(' ').length
    const index = results.indexOf(tabStop)
    const destinations: Record<string, number> = {
      ArrowLeft: index - 1,
      ArrowRight: index + 1,
      ArrowDown: fromSearch ? 0 : index + columns,
      ArrowUp: index - columns,
      Home: 0,
      End: results.length - 1,
    }
    e.preventDefault()
    const next = Math.max(0, Math.min(results.length - 1, destinations[e.key]))
    grid.current.querySelectorAll('button')[next]?.focus()
  }

  return (
    <>
      <div className="fp-icon-search">
        <label>
          <Search size={15} />
          <input
            type="search"
            aria-label="搜索图标"
            placeholder="搜索图标"
            autoComplete="off"
            value={search}
            onChange={(e) => query(e.target.value)}
            onKeyDown={key}
          />
        </label>
        {close && (
          <button type="button" title="关闭图标库" aria-label="关闭图标库" onClick={close}>
            <X size={17} />
          </button>
        )}
      </div>
      <div ref={grid} className="fp-icon-grid" role="group" aria-label="候选图标" onKeyDown={key}>
        {results.map((name) => {
          const Glyph = icons[name]
          const label = iconLabel(name)
          return (
            <button
              key={name}
              type="button"
              title={label + ' · ' + name}
              aria-label={label}
              aria-pressed={current ? current === name : undefined}
              tabIndex={tabStop === name ? 0 : -1}
              onFocus={() => focus(name)}
              onPointerDown={drag && ((e) => drag.start(e, name))}
              onPointerMove={drag?.move}
              onPointerUp={drag?.finish}
              onPointerCancel={drag?.cancel}
              onLostPointerCapture={drag?.cancel}
              onContextMenu={drag && ((e) => e.preventDefault())}
              onClick={(e) => {
                // Drag-enabled buttons commit pointer taps in finish().
                if (!drag || e.detail === 0) choose(name)
              }}
            >
              <Glyph size={19} strokeWidth={1.9} fill={name === 'Star' ? 'currentColor' : 'none'} />
            </button>
          )
        })}
        {!results.length && <small role="status">没有匹配的图标</small>}
      </div>
    </>
  )
}

export function IconPalette({ anchor, scope, choose, drop, close }: Props) {
  const panel = useRef<HTMLDivElement>(null)
  const drag = useRef<Pick | undefined>(undefined)
  const ghost = useRef<HTMLDivElement>(null)
  const [moving, setMoving] = useState<IconName>()
  function cancel() {
    if (!drag.current) return
    drag.current = undefined
    setMoving(undefined)
  }
  function dismiss() {
    close()
    anchor.focus({ preventScroll: true })
  }
  function pick(name: string) {
    choose(name)
    dismiss()
  }
  useLayoutEffect(() => {
    const box = panel.current!
    const dock = anchor.closest('.fp-dock') ?? anchor
    const stage = scope.querySelector('.fp-stage')
    const sheet =
      stage?.querySelector('.fp-frame[data-active] .fp-sheet') ?? stage?.querySelector('.fp-sheet')
    function position() {
      const area = scope.getBoundingClientRect()
      const button = anchor.getBoundingClientRect()
      const bottom = area.bottom - dock.getBoundingClientRect().top + 9
      const board = sheet?.getBoundingClientRect()
      // Keep the drop target visible when a phone artboard has room beside it.
      const left = board ? board.left - area.left - 30 : 0
      const right = board ? area.right - board.right - 30 : 0
      const side = board && Math.max(left, right) >= 244 && area.height - bottom >= 440
      box.style.width = side ? Math.min(366, Math.max(left, right)) + 'px' : ''
      const x = side
        ? left >= right
          ? left + 12 - box.offsetWidth
          : area.width - right - 12
        : button.left - area.left + (button.width - box.offsetWidth) / 2
      box.style.left = Math.max(8, Math.min(x, area.width - box.offsetWidth - 8)) + 'px'
      box.style.bottom = bottom + 'px'
      box.style.maxHeight = Math.max(100, area.height - bottom - 8) + 'px'
    }
    position()
    const resize = new ResizeObserver(position)
    resize.observe(scope)
    resize.observe(dock)
    if (sheet) resize.observe(sheet)
    stage?.addEventListener('scroll', position)
    dock.addEventListener('scroll', position)
    if (matchMedia('(pointer: fine)').matches) box.querySelector('input')?.focus({ preventScroll: true })
    else box.focus({ preventScroll: true })
    return () => {
      resize.disconnect()
      stage?.removeEventListener('scroll', position)
      dock.removeEventListener('scroll', position)
    }
  }, [scope, anchor])
  const hide = useEffectEvent(close)
  useLayoutEffect(() => {
    function outside(e: Event) {
      if (e.target instanceof Node && !anchor.contains(e.target) && !panel.current?.contains(e.target)) hide()
    }
    function escape(e: globalThis.KeyboardEvent) {
      if (e.key !== 'Escape' || e.isComposing) return
      e.preventDefault()
      e.stopPropagation()
      hide()
      anchor.focus({ preventScroll: true })
    }
    document.addEventListener('pointerdown', outside, true)
    document.addEventListener('focusin', outside, true)
    window.addEventListener('keydown', escape, true)
    window.addEventListener('blur', cancel)
    return () => {
      document.removeEventListener('pointerdown', outside, true)
      document.removeEventListener('focusin', outside, true)
      window.removeEventListener('keydown', escape, true)
      window.removeEventListener('blur', cancel)
    }
  }, [anchor])

  function start(e: PointerEvent<HTMLButtonElement>, name: IconName) {
    if (!e.isPrimary || e.button !== 0 || drag.current) return
    e.currentTarget.setPointerCapture(e.pointerId)
    drag.current = {
      id: e.pointerId,
      name,
      x: e.clientX,
      y: e.clientY,
      time: e.timeStamp,
      mode: 'pending',
      scrollTop: e.currentTarget.parentElement!.scrollTop,
    }
  }
  function move(e: PointerEvent<HTMLButtonElement>) {
    const d = drag.current
    if (!d || d.id !== e.pointerId) return
    const list = e.currentTarget.parentElement!
    const dx = e.clientX - d.x
    const dy = e.clientY - d.y
    if (d.mode === 'pending') {
      const canScroll = dy > 0 ? d.scrollTop > 0 : d.scrollTop + list.clientHeight < list.scrollHeight
      d.mode = iconGesture(e.pointerType === 'touch', dx, dy, e.timeStamp - d.time, canScroll)
      if (d.mode === 'pending') return
      if (d.mode === 'drag') setMoving(d.name)
    }
    if (d.mode === 'scroll') {
      list.scrollTop = d.scrollTop - dy
      return
    }
    const area = scope.getBoundingClientRect()
    ghost.current!.style.transform =
      'translate(' + (e.clientX - area.left) + 'px,' + (e.clientY - area.top) + 'px)'
  }
  function finish(e: PointerEvent<HTMLButtonElement>) {
    const d = drag.current
    if (!d || d.id !== e.pointerId) return
    cancel()
    if (d.mode === 'pending') pick(d.name)
    if (d.mode === 'drag' && drop(d.name, e.clientX, e.clientY)) close()
  }
  const Glyph = moving && icons[moving]
  return (
    <>
      <div
        ref={panel}
        role="dialog"
        aria-label="图标库"
        className="fp-icon-library"
        tabIndex={-1}
        data-dragging={moving ? '' : undefined}
      >
        <IconGrid choose={pick} drag={{ start, move, finish, cancel }} close={dismiss} />
      </div>
      <div className="fp-icon-ghost" ref={ghost} aria-hidden="true">
        {Glyph && <Glyph size={24} fill={moving === 'Star' ? 'currentColor' : 'none'} />}
      </div>
    </>
  )
}

export function IconField({ icon, change }: { icon?: string; change: (name: string) => void }) {
  const [open, toggle] = useState(false)
  const button = useRef<HTMLButtonElement>(null)
  const name = icon && Object.hasOwn(icons, icon) ? (icon as IconName) : 'Heart'
  const Glyph = icons[name]
  function close() {
    toggle(false)
    button.current?.focus({ preventScroll: true })
  }
  return (
    <div
      className="fp-icon-field"
      onKeyDown={(e) => {
        if (open && e.key === 'Escape' && !e.nativeEvent.isComposing) {
          e.preventDefault()
          e.stopPropagation()
          close()
        }
      }}
    >
      <button
        className="fp-icon-current"
        ref={button}
        type="button"
        aria-expanded={open}
        aria-label={'更换图标 ' + iconLabel(name)}
        title={'更换图标 · ' + iconLabel(name)}
        onClick={() => toggle(!open)}
      >
        <Glyph size={18} fill={name === 'Star' ? 'currentColor' : 'none'} />
        <span>{iconLabel(name)}</span>
        <ChevronDown size={14} />
      </button>
      {open && (
        <IconGrid
          current={name}
          choose={(value) => {
            if (value !== name) change(value)
            close()
          }}
        />
      )}
    </div>
  )
}
