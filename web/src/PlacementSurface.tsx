import { useLayoutEffect, useState, useRef, useMemo, type PointerEvent } from 'react'
import { icons } from './protoArtboard'
import { insert, kinds, clamp, bound, type Layer, type Page } from './protoData'
import { positioned, onPage, type Placement, type XY } from './placement'
import './placement.css'

type Props = {
  active?: boolean
  page: Page
  scale: number
  selection: Placement
  add: (layer: Layer) => void
}
export function PlacementSurface({ active = true, page, scale, selection, add }: Props) {
  const el = useRef<HTMLDivElement>(null)
  const start = useRef<{ id: number; at: XY; client: XY } | undefined>(undefined)
  const [cursor, move] = useState<XY>()
  const layer = useMemo(
    () => ({ ...insert(selection.type, page), ...(selection.icon ? { icon: selection.icon } : {}) }),
    [page, selection],
  )
  useLayoutEffect(() => {
    if (active) el.current?.focus({ preventScroll: true })
  }, [selection, active])
  const current =
    cursor && positioned(layer, page, selection.icon ? cursor : (start.current?.at ?? cursor), cursor)
  const Glyph = selection.icon ? icons[selection.icon as keyof typeof icons] : undefined
  function point(e: PointerEvent<HTMLDivElement>) {
    return onPage(page, e.currentTarget.getBoundingClientRect(), { x: e.clientX, y: e.clientY })
  }
  function down(e: PointerEvent<HTMLDivElement>) {
    if (!e.isPrimary || e.button !== 0 || e.ctrlKey) return
    e.stopPropagation()
    e.currentTarget.setPointerCapture(e.pointerId)
    const at = point(e)
    start.current = { id: e.pointerId, at, client: { x: e.clientX, y: e.clientY } }
    move(at)
  }
  function finish(e: PointerEvent<HTMLDivElement>) {
    const d = start.current
    if (!d || d.id !== e.pointerId) return
    start.current = undefined
    e.stopPropagation()
    const dragged = Math.hypot(e.clientX - d.client.x, e.clientY - d.client.y) > 4
    const at = point(e)
    add(positioned(layer, page, Glyph ? at : d.at, dragged ? at : undefined))
  }
  return (
    <div
      className="fp-place"
      data-kind={selection.type}
      ref={el}
      tabIndex={active ? 0 : -1}
      role="button"
      aria-label={'放置' + kinds[selection.type] + '，方向键定位，回车确认，Esc 取消'}
      onPointerDown={down}
      onPointerUp={finish}
      onPointerMove={(e) => {
        if (e.isPrimary) move(point(e))
      }}
      onPointerLeave={() => {
        if (!start.current) move(undefined)
      }}
      onPointerCancel={() => {
        start.current = undefined
        move(undefined)
      }}
      onLostPointerCapture={() => {
        if (start.current) {
          start.current = undefined
          move(undefined)
        }
      }}
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        if (e.ctrlKey || e.metaKey || e.altKey) return
        const { x, y } = cursor ?? { x: Math.round(page.width / 2), y: Math.round(page.height / 2) }
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          add(positioned(layer, page, { x, y }))
          return
        }
        if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return
        e.preventDefault()
        const step = e.shiftKey ? 10 : 1
        move({
          x: clamp(x + (e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0), 0, page.width),
          y: clamp(y + (e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0), 0, page.height),
        })
      }}
    >
      {current && (
        <span
          className="fp-drop-hint"
          style={{
            left: current.x * scale,
            top: current.y * scale,
            width: current.w * scale,
            height: current.h * scale,
          }}
        >
          {Glyph && <Glyph size={24 * scale} />}
        </span>
      )}
    </div>
  )
}

export function InlineText({
  layer,
  page,
  scale,
  existing,
  draft,
  finish,
}: {
  layer: Layer
  page: Page
  scale: number
  existing: boolean
  draft: (value: string) => void
  finish: (value?: Layer) => void
}) {
  const field = useRef<HTMLTextAreaElement>(null)
  const done = useRef(false)
  const [value, set] = useState(layer.text ?? '')
  const [height, resize] = useState(layer.h)
  const size = layer.size ?? 18
  useLayoutEffect(() => {
    const t = field.current!
    t.focus({ preventScroll: true })
    t.select()
  }, [])
  useLayoutEffect(() => {
    const t = field.current!
    t.style.paddingTop = '0px'
    t.style.height = '0px'
    const measured = t.scrollHeight
    const h = clamp(Math.ceil(measured / scale), layer.h, page.height - layer.y)
    t.style.height = h * scale + 'px'
    t.style.paddingTop = Math.max(0, (h * scale - measured) / 2) + 'px'
    resize(h)
  }, [value, layer.h, page.height, layer.y, scale])
  function save(cancel = false) {
    if (done.current) return
    done.current = true
    if (cancel || !value.trim() || (existing && value === layer.text)) finish()
    else finish(bound({ ...layer, text: value, h: height }, page))
  }
  return (
    <textarea
      className="fp-inline-text"
      aria-label="画板文本"
      ref={field}
      maxLength={5000}
      value={value}
      onChange={(e) => {
        set(e.target.value)
        draft(e.target.value)
      }}
      onBlur={() => save()}
      style={{
        left: layer.x * scale,
        top: layer.y * scale,
        width: layer.w * scale,
        height: height * scale,
        fontSize: size * scale,
        fontWeight: layer.weight ?? 400,
        textAlign: layer.align ?? 'left',
      }}
      onKeyDown={(e) => {
        e.stopPropagation()
        if (e.nativeEvent.isComposing) return
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
          e.preventDefault()
          save()
          return
        }
        if (e.key === 'Escape' || (e.key === 'Enter' && !e.shiftKey)) {
          e.preventDefault()
          save(e.key === 'Escape')
        }
      }}
      onDoubleClick={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
    />
  )
}
