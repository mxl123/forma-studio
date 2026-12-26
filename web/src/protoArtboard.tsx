import { display, inputValue, invalidInput, type Logic } from './logic'
import { present, visible, type Playback } from './behavior'
import { phoneChrome } from './phoneChrome'
import { assetURL } from './assets'
import { memo, useMemo, type CSSProperties } from 'react'
import { playLayer } from './layerAnimation'
import { bounds, members, type Box } from './layerActions'
import {
  House,
  Compass,
  Search,
  Map,
  MapPin,
  Heart,
  Bookmark,
  User,
  CircleUser,
  Clock,
  Calendar,
  CalendarDays,
  Sun,
  Cloud,
  Camera,
  Image,
  Star,
  Plane,
  Coffee,
  ShoppingBag,
  ShoppingCart,
  Gift,
  Bike,
  Car,
  Building2,
  Globe,
  Bell,
  Mail,
  MessageCircle,
  Settings,
  Menu,
  ChevronLeft,
  ChevronRight,
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  X,
  Plus,
  Check,
  Share,
  SquarePen,
  Ellipsis,
  Sparkles,
  Eye,
  Lock,
  Play,
  Wifi,
  BatteryFull,
  Signal,
} from 'lucide-react'
import { defaults, kinds, type Layer, type Page } from './protoData'

export const icons = {
  House,
  Compass,
  Search,
  Map,
  MapPin,
  Heart,
  Bookmark,
  User,
  CircleUser,
  Clock,
  Calendar,
  CalendarDays,
  Sun,
  Cloud,
  Camera,
  Image,
  Star,
  Plane,
  Coffee,
  ShoppingBag,
  ShoppingCart,
  Gift,
  Bike,
  Car,
  Building2,
  Globe,
  Bell,
  Mail,
  MessageCircle,
  Settings,
  Menu,
  ChevronLeft,
  ChevronRight,
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  X,
  Plus,
  Check,
  Share,
  SquarePen,
  Ellipsis,
  Sparkles,
  Eye,
  Lock,
  Play,
}
export type Mode = 'review' | 'play' | 'edit'
export type Tool = 'select' | 'pan' | 'pin' | 'marquee'
export type Point = { pageId: string; x: number; y: number }
export type Pin = Point & { id: string; number: number }
type BoardProps = {
  frameless?: boolean
  overlay?: React.ReactNode
  page: Page
  scale: number
  mode: Mode
  tool: Tool
  pins: Pin[]
  activePin?: string
  selected?: string
  showLinks: boolean
  choose: (layerId?: string) => void
  selection?: string[]
  marquee?: Box
  playback: Playback
  busy: boolean
  logic: Logic
  input: (layer: Layer, value: string) => void
  feedback?: { group: string; message: string }
  wiring: boolean
  trigger: (layer: Layer) => void
  addPin: (p: Point) => void
  openPin: (id: string) => void
}

function StatusBar({ clock, icons, gesture }: ReturnType<typeof phoneChrome>) {
  // A faint edge keeps white controls legible over highlights in photos.
  function tint(color: 'white' | 'black') {
    return { color, filter: color === 'white' ? 'drop-shadow(0 0 1px #000a)' : undefined }
  }
  return (
    <>
      <div className="fp-status" aria-hidden="true">
        <span style={tint(clock)}>9:41</span>
        <i />
        <span style={tint(icons)}>
          <Signal size={19} strokeWidth={3} />
          <Wifi size={18} strokeWidth={3} />
          <BatteryFull size={26} />
        </span>
      </div>
      <span className="fp-gesture" aria-hidden="true" style={tint(gesture)} />
    </>
  )
}

export function geometry(l: Layer): CSSProperties {
  return { left: l.x, top: l.y, width: l.w, height: l.h }
}
type Binding = { value: string; invalid: boolean; numeric: boolean; onInput: (value: string) => void }
const Visual = memo(function Visual({
  model,
  mode,
  binding,
  disabled,
  interactive,
}: {
  model: Layer
  mode: Mode
  binding?: Binding
  disabled: boolean
  interactive: boolean
}) {
  const l = { ...defaults[model.type], ...model }
  const style: CSSProperties = {
    backgroundColor: l.bg,
    color: l.color,
    borderRadius: l.radius,
    fontSize: l.size,
    fontWeight: l.weight,
    textAlign: l.align,
    justifyContent:
      l.align === 'right' ? 'flex-end' : l.align === 'center' || l.type === 'icon' ? 'center' : 'flex-start',
  }
  const Glyph = icons[l.icon as keyof typeof icons] ?? Heart
  // A stable ref starts only on entry or when a conditional layer reappears.
  // Animate the hit area and the visual together, in artboard coordinates.
  const entry = mode === 'play' && model.animation?.trigger === 'enter' ? model.animation : undefined
  const onEntry = useMemo(
    () =>
      entry
        ? (node: HTMLDivElement | null) => {
            if (node?.parentElement) return playLayer(node.parentElement, entry)
          }
        : undefined,
    [entry],
  )
  return (
    <div ref={onEntry} className={'fp-visual fp-' + l.type} style={style}>
      {l.type === 'image' ? (
        <>
          {l.src && <img alt={l.text || ''} draggable={false} src={assetURL(l.src)} />}
          {l.shade && <i />}
        </>
      ) : l.type === 'icon' ? (
        <Glyph size={l.size} strokeWidth={2} fill={l.icon === 'Star' ? 'currentColor' : 'none'} />
      ) : l.type === 'input' ? (
        <>
          {mode === 'play' && !interactive ? (
            <input
              aria-label={l.text || '输入内容'}
              autoComplete="off"
              maxLength={5000}
              disabled={disabled}
              aria-invalid={binding?.invalid}
              inputMode={binding?.numeric ? 'decimal' : undefined}
              placeholder={l.text}
              value={binding?.value}
              onChange={binding ? (e) => binding.onInput(e.target.value) : undefined}
            />
          ) : (
            binding?.value || l.text
          )}
        </>
      ) : (
        (l.type === 'text' || l.type === 'button') && l.text
      )}
    </div>
  )
})

function ArtboardView(props: BoardProps) {
  const {
    page,
    mode,
    scale,
    tool,
    selected,
    choose,
    playback,
    logic,
    busy,
    input,
    feedback,
    wiring,
    trigger,
    addPin,
    openPin,
    pins,
    activePin,
    showLinks,
  } = props
  const edit = mode === 'edit',
    play = mode === 'play',
    placing = tool === 'pin' && mode === 'review'
  const selectedItems = members(page, props.selection ?? []).filter((l) => !l.hidden)
  const sel = selectedItems.length ? bounds(selectedItems) : undefined
  const multi = selectedItems.length > 1
  const locked = selectedItems.some((l) => l.locked)
  function boxStyle(b: Box) {
    return { left: b.x * scale, top: b.y * scale, width: b.w * scale, height: b.h * scale }
  }
  return (
    <div
      className={'fp-sheet' + (page.device === 'app' ? ' fp-phone' : '')}
      data-page={page.id}
      style={{ width: page.width * scale, height: page.height * scale, '--fp-zoom': scale } as CSSProperties}
      onClick={(e) => {
        if (placing) {
          const rect = e.currentTarget.getBoundingClientRect()
          const fraction = (v: number) => Math.max(0, Math.min(1, v))
          addPin({
            pageId: page.id,
            x: fraction((e.clientX - rect.left) / rect.width),
            y: fraction((e.clientY - rect.top) / rect.height),
          })
        } else if (!play && !edit && tool === 'select') choose()
      }}
    >
      <div className="fp-mask">
        <div
          className="fp-art"
          style={{ width: page.width, height: page.height, transform: 'scale(' + scale + ')' }}
        >
          {page.elements.map((l) => {
            if (l.hidden) return null
            const behavior = display(logic, l)
            const hidden = !visible(playback, l) || !behavior.show
            if (!behavior.show && selected !== l.id) return null
            if (hidden && (play || (!edit && !wiring && selected !== l.id))) return null
            const view = present(playback, l)
            const warning = feedback && l.behavior?.kind === 'hint' && feedback.group === l.behavior.group
            const shown = warning
              ? { ...view.layer, text: feedback.message }
              : behavior.text !== undefined
                ? { ...view.layer, text: behavior.text }
                : view.layer
            const action = view.interactive || behavior.interactive
            const interactive = action || l.animation?.trigger === 'tap'
            const actionable = play && interactive
            const disabled = !!view.disabled || !behavior.enabled || busy
            const binding = l.effect?.bind
              ? {
                  value: inputValue(logic, l),
                  numeric: typeof logic.initial.get(l.effect.bind) === 'number',
                  invalid: invalidInput(logic, l),
                  onInput: (value: string) => input(l, value),
                }
              : undefined
            const label = shown.text || (l.icon === 'ChevronLeft' ? '返回' : l.icon) || kinds[l.type]
            const focusable = actionable || wiring
            return (
              <div
                key={l.id}
                style={geometry(l)}
                data-layer={l.id}
                data-latent={(hidden && selected !== l.id) || undefined}
                data-warning={warning || undefined}
                data-route={l.link}
                data-inactive={view.disabled || (!behavior.enabled && !hidden) || undefined}
                className={
                  'fp-layer' +
                  (interactive ? ' fp-link' : '') +
                  (l.type === 'hotspot' ? ' fp-hit' : '') +
                  (play && !actionable && l.type === 'input' ? ' fp-live' : '') +
                  (showLinks && actionable ? ' fp-show' : '')
                }
                role={focusable ? 'button' : undefined}
                tabIndex={focusable ? 0 : undefined}
                aria-label={wiring ? '选择连线起点 ' + label : actionable ? label : undefined}
                aria-pressed={wiring ? l.id === selected : actionable ? view.pressed : undefined}
                aria-disabled={actionable ? disabled : undefined}
                aria-live={play && l.behavior?.kind === 'hint' ? 'polite' : undefined}
                data-locked={l.locked || undefined}
                onKeyDown={(e) => {
                  if (focusable && (e.key === 'Enter' || e.key === ' ')) {
                    e.preventDefault()
                    if (!e.repeat) e.currentTarget.click()
                  }
                }}
                onClick={(e) => {
                  if (actionable && !busy && behavior.enabled) {
                    if (!disabled && l.animation?.trigger === 'tap') playLayer(e.currentTarget, l.animation)
                    if (action) trigger(l)
                  } else if (tool === 'select' && !play) {
                    e.stopPropagation()
                    if (!edit) choose(l.id)
                  }
                }}
              >
                <Visual
                  model={shown}
                  mode={mode}
                  binding={binding}
                  disabled={disabled}
                  interactive={interactive}
                />
                {view.pressed && (
                  <span className="fp-checked" aria-hidden="true">
                    <Check size={12} strokeWidth={3} />
                  </span>
                )}
              </div>
            )
          })}
          {page.device === 'app' && !props.frameless && <StatusBar {...phoneChrome(page, playback, logic)} />}
        </div>
      </div>
      {props.overlay}
      {sel && !play && tool === 'select' && (
        <>
          {multi && selectedItems.map((l) => <div key={l.id} className="fp-part" style={boxStyle(l)} />)}
          <div className="fp-outline" data-locked={locked || undefined} style={boxStyle(sel)}>
            {edit && props.selection?.length === 1 && !locked && (
              <button
                className="fp-resize"
                aria-label="拖动调整大小"
                title="拖动调整大小"
                onClick={(e) => e.stopPropagation()}
              />
            )}
          </div>
        </>
      )}
      {props.marquee && <div className="fp-marquee" style={boxStyle(props.marquee)} />}
      {mode === 'review' &&
        !wiring &&
        pins.map((p) => (
          <button
            key={p.id}
            className={'fp-pin' + (activePin === p.id ? ' is-active' : '')}
            style={{ left: p.x * 100 + '%', top: p.y * 100 + '%' }}
            aria-label={'查看批注 ' + p.number}
            aria-pressed={activePin === p.id}
            onClick={(e) => {
              e.stopPropagation()
              openPin(p.id)
            }}
          >
            {p.number}
          </button>
        ))}
    </div>
  )
}

// Idle editing boards have no play, pin or selection callbacks. Keep their
// DOM mounted across selection changes so pointer capture survives a drag.
export const Artboard = memo(
  ArtboardView,
  (a, b) =>
    a.mode === 'edit' &&
    b.mode === 'edit' &&
    !a.selection &&
    !b.selection &&
    !a.overlay &&
    !b.overlay &&
    a.page === b.page &&
    a.tool === b.tool &&
    a.scale === b.scale &&
    a.playback === b.playback &&
    a.logic === b.logic &&
    a.busy === b.busy &&
    !a.selected &&
    !b.selected &&
    !a.marquee &&
    !b.marquee,
)
