import {
  lazy,
  Suspense,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent,
  type ReactNode,
} from 'react'
import {
  ChevronLeft,
  Copy,
  Eye,
  Hand,
  Maximize,
  Minimize,
  Proportions,
  Spline,
  Unlink,
  MessageCirclePlus,
  Minus,
  MousePointer2,
  PanelRight,
  Pencil,
  Play,
  Plus,
  Redo2,
  RotateCcw,
  Undo2,
  X,
  ZoomIn,
  RectangleVertical,
  type LucideIcon,
} from 'lucide-react'
import { Artboard, type Mode, type Pin, type Point, type Tool } from './protoArtboard'
import { DesignNav, symbols } from './DesignNav'
import { equalDesign } from './canvasMerge'
import {
  bound,
  defaults,
  insert,
  kinds,
  makePage,
  uid,
  type Design,
  type Kind,
  type Layer,
  type Page,
} from './protoData'
import { Bridge, FlowMenu, MiniMap } from './Flow'
import { focusScroll, frame, type Viewport } from './viewport'
import { activate, createPlayback, present, visible, type Playback } from './behavior'
import { usePrototypeLogic } from './PrototypeLogic'
import { display } from './logic'
import { previewStates, validPreview, type StatePreview } from './previewStates'
import { useCanvasFullscreen } from './useCanvasFullscreen'
import { Wiring } from './Wiring'
import './prototype.css'
import './interaction.css'

const Inspector = lazy(async () => ({ default: (await import('./protoInspector')).Inspector }))
export { makePrototype, type Design } from './protoData'
export type PrototypeProps = {
  projectId?: string
  design: Design
  onChange: (design: Design) => void
  canEdit: boolean
  canComment: boolean
  pins: Pin[]
  activePin?: string
  onPin: (id: string) => void
  onAddPin: (point: Point) => void
  onImmersive: (yes: boolean) => void
  onPage?: (id: string) => void
  focusPage?: { id: string; tick: number; layer?: string }
  onLayer?: (id?: string) => void
}
type ButtonProps = {
  title: string
  children?: ReactNode
  icon?: LucideIcon
  action: () => void
  active?: boolean
  disabled?: boolean
  className?: string
}
function Action({ title, children, icon: Icon, action, active, disabled, className = '' }: ButtonProps) {
  return (
    <button
      type="button"
      title={title}
      aria-label={title}
      aria-pressed={active}
      disabled={disabled}
      className={'fp-action ' + className + (active ? ' is-current' : '')}
      onClick={action}
    >
      {Icon && <Icon size={18} strokeWidth={1.85} />}
      {children}
    </button>
  )
}
function Inspect({ model, above, close }: { model: Layer; above: boolean; close: () => void }) {
  const [copied, setCopied] = useState(false)
  const l = { ...defaults[model.type], ...model }
  const rules = {
    left: l.x + 'px',
    top: l.y + 'px',
    width: l.w + 'px',
    height: l.h + 'px',
    ...(l.bg && { background: l.bg }),
    ...(l.color && { color: l.color }),
    ...(l.radius && { 'border-radius': l.radius + 'px' }),
    ...(l.size && { 'font-size': l.size + 'px' }),
    ...(l.weight && { 'font-weight': l.weight }),
  }
  const css = Object.entries(rules)
    .map(([k, v]) => k + ': ' + v + ';')
    .join('\n')
  return (
    <div className={'fp-measure' + (above ? ' at-top' : '')} aria-label="图层信息">
      <strong>{kinds[l.type]}</strong>
      <code title="图层 ID">{l.id}</code>
      <span>
        {l.w} × {l.h}
      </span>
      {l.size && <span>{l.size} px</span>}
      {(l.bg || l.color) && <i style={{ background: l.color || l.bg }} />}
      <Action
        title="复制样式"
        action={async () => {
          try {
            await navigator.clipboard.writeText(css)
            setCopied(true)
            setTimeout(() => setCopied(false), 1800)
          } catch {
            prompt('复制以下样式', css)
          }
        }}
        icon={Copy}
      >
        {copied ? '已复制' : 'CSS'}
      </Action>
      <Action title="取消选择" icon={X} action={close} />
    </div>
  )
}

type Session = { before: Design[]; after: Design[]; expected: Design; key?: string; time: number }
export function Prototype(props: PrototypeProps) {
  const { design, onChange, onImmersive, onAddPin, onPin, canEdit, canComment, pins, activePin, focusPage } =
    props
  const [mode, setMode] = useState<Mode>('review')
  const [tool, setTool] = useState<Tool>('select')
  const [viewport, measure] = useState<Viewport>({ w: 0, h: 0 })
  const [zoom, setZoom] = useState<number | null>(null)
  const [pageId, selectPage] = useState(focusPage?.id ?? design.pages[0].id)
  const [layerId, selectLayer] = useState<string>()
  const [wide, setWide] = useState(() => window.innerWidth >= 1110)
  useEffect(() => {
    const desktop = matchMedia('(min-width:1110px)')
    const resize = () => {
      setWide(desktop.matches)
      setLayers(false)
    }
    desktop.addEventListener('change', resize)
    return () => desktop.removeEventListener('change', resize)
  }, [])
  const [inspector, setInspector] = useState(true)
  const [interactions, setInteractions] = useState(false)
  const [preview, setPreview] = useState<StatePreview>(() => new Map())
  const [layers, setLayers] = useState(false)
  const [links, setLinks] = useState(false)
  const [zoomMenu, setZoomMenu] = useState(false)
  const [trail, record] = useState<string[]>([])
  const [message, notify] = useState('')
  const screen = useCanvasFullscreen(notify)
  const [connecting, setConnecting] = useState(false)
  const defaults = useMemo(() => createPlayback(design), [design])
  const priorEdit = useRef<
    { id: string; layer?: string; zoom: number | null; x: number; y: number; inspector: boolean } | undefined
  >(undefined)
  const [feedbackGroup, setFeedbackGroup] = useState<string>()
  const [trial, setTrial] = useState<Playback>()
  const stage = useRef<HTMLDivElement>(null)
  const history = useRef<Session>({ before: [], after: [], expected: design, time: 0 })
  const pan = useRef<{ x: number; y: number; id: number } | null>(null)
  const review = mode === 'review',
    edit = mode === 'edit',
    play = mode === 'play'
  const program = usePrototypeLogic({ design, projectId: props.projectId, stage, play, notify })
  const wiring = connecting && canEdit && review && tool === 'select'
  const playback = play && trial ? trial : defaults
  const canvasLogic = useMemo(
    () => (edit ? previewStates(program.logic, preview) : program.logic),
    [edit, program.logic, preview],
  )
  useEffect(() => setPreview((prev) => validPreview(design.machines, prev)), [design.machines])
  useEffect(() => setPreview(new Map()), [props.projectId])
  const page = design.pages.find((p) => p.id === pageId) ?? design.pages[0]
  useEffect(() => {
    props.onPage?.(page.id)
  }, [page.id, props.onPage])
  const selected = page.elements.find((l) => l.id === layerId)
  useEffect(() => props.onLayer?.(selected?.id), [selected?.id, props.onLayer])
  function previewChange(next: StatePreview) {
    if (!edit) return
    const choices = validPreview(design.machines, next)
    setPreview(choices)
    if (
      selected &&
      (!visible(playback, selected) || !display(previewStates(program.logic, choices), selected).show)
    )
      selectLayer(undefined)
  }
  const inlineFeedback =
    play &&
    message &&
    feedbackGroup &&
    page.elements.some(
      (l) =>
        l.behavior?.kind === 'hint' &&
        l.behavior.group === feedbackGroup &&
        visible(playback, l) &&
        (l.type === 'text' || l.type === 'button'),
    )
  const backToEdit = play && !!priorEdit.current && canEdit
  const pages = review ? design.pages : [page]
  const { gap, pad, scale } = frame(viewport, pages, review, zoom, play)

  useLayoutEffect(() => {
    const el = stage.current!
    const observe = new ResizeObserver(([entry]) => {
      const { width: w, height: h } = entry.contentRect
      if (w > 0 && h > 0) measure({ w, h })
    })
    observe.observe(el)
    return () => observe.disconnect()
  }, [])
  useEffect(() => {
    // New data from another collaborator invalidates stale local undo entries.
    const session = history.current
    if (!equalDesign(session.expected, design)) {
      history.current = { before: [], after: [], expected: design, time: 0 }
      if (!selected) selectLayer(undefined)
      if (trial || program.active) {
        program.reset()
        setTrial(undefined)
        notify('协作者已更新原型，演示状态已重置')
      }
    }
  }, [design])
  useEffect(() => {
    if (!message) {
      setFeedbackGroup(undefined)
      return
    }
    const id = setTimeout(() => notify(''), 3700)
    return () => clearTimeout(id)
  }, [message])
  useLayoutEffect(() => {
    if (!canEdit) setConnecting(false)
    if (!canEdit && edit) switchMode('review')
    if (!canComment && tool === 'pin') setTool('select')
  }, [canEdit, canComment, edit, tool])

  function center(id: string, x = 0.5, y = 0.5, always = false) {
    const el = stage.current
    const sheet = el?.querySelector<HTMLElement>('[data-page="' + CSS.escape(id) + '"]')
    if (!el || !sheet) return
    const a = el.getBoundingClientRect(),
      b = sheet.getBoundingClientRect()
    const delta = focusScroll(a, b, x, y, always)
    if (delta.left || delta.top)
      el.scrollBy({
        ...delta,
        behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
      })
  }
  const lastRequest = useRef<PrototypeProps['focusPage']>(undefined)
  const lastPin = useRef<string | undefined>(undefined)
  // A thread can trigger both navigation and pin focus. Issue one scroll,
  // otherwise two competing smooth scrolls can leave half a phone offscreen.
  useEffect(() => {
    if (!viewport.w || !review) return
    const pin = pins.find((p) => p.id === activePin)
    // On resize, keep the user's current board in view even if a previous
    // discussion still has focus in the sidebar.
    if (lastRequest.current === focusPage && lastPin.current === activePin) {
      const point = pin?.pageId === page.id ? pin : undefined
      const x = selected ? (selected.x + selected.w / 2) / page.width : point?.x
      const y = selected ? (selected.y + selected.h / 2) / page.height : point?.y
      const timer = requestAnimationFrame(() => center(page.id, x, y))
      return () => cancelAnimationFrame(timer)
    }
    const id = pin?.pageId ?? focusPage?.id
    const target = design.pages.find((p) => p.id === id)
    if (!target) return
    const item = pin ? undefined : target.elements.find((l) => l.id === focusPage?.layer)
    selectPage(target.id)
    selectLayer(item?.id)
    if (item) setTool('select')
    const x = item ? (item.x + item.w / 2) / target.width : pin?.x
    const y = item ? (item.y + item.h / 2) / target.height : pin?.y
    const timer = requestAnimationFrame(() => {
      lastRequest.current = focusPage
      lastPin.current = activePin
      center(target.id, x, y, !pin && !item)
    })
    return () => cancelAnimationFrame(timer)
  }, [activePin, focusPage?.tick, focusPage?.id, viewport.w, viewport.h])
  function go(id: string) {
    notify('')
    selectPage(id)
    selectLayer(undefined)
    setLayers(false)
    setZoom(null)
    setZoomMenu(false)
    stage.current?.scrollTo(0, 0)
  }
  function leaveMode() {
    const origin = priorEdit.current
    if (!backToEdit || !origin || !design.pages.some((p) => p.id === origin.id)) {
      switchMode('review')
      return
    }
    switchMode('edit', origin.id)
    selectLayer(origin.layer)
    setZoom(origin.zoom)
    setInspector(origin.inspector)
    requestAnimationFrame(() => stage.current?.scrollTo(origin.x, origin.y))
  }
  function switchMode(next: Mode, id = page.id) {
    priorEdit.current =
      edit && next === 'play'
        ? {
            id: page.id,
            layer: selected?.id,
            zoom,
            x: stage.current?.scrollLeft ?? 0,
            y: stage.current?.scrollTop ?? 0,
            inspector,
          }
        : undefined
    program.reset()
    if (next === 'review') setPreview(new Map())
    setMode(next)
    setConnecting(false)
    setTrial(undefined)
    notify('')
    setTool('select')
    record([])
    setLinks(false)
    onImmersive(next !== 'review')
    go(id)
    if (next === 'edit') setInspector(window.innerWidth > 720)
    if (next === 'review') requestAnimationFrame(() => center(id))
  }
  function jump(id: string) {
    if (id === page.id) return
    record((t) => [...t.slice(-99), page.id])
    go(id)
  }
  function trigger(layer: Layer) {
    const result = activate(playback, layer)
    setFeedbackGroup(result.message ? layer.behavior?.group : undefined)
    notify(result.message ?? '')
    if (!result.allowed) return
    program.apply(layer, () => {
      if (result.playback !== playback) setTrial(result.playback)
      if (layer.link) jump(layer.link)
      else if (layer.behavior?.kind === 'submit') notify('已在本次演示中保存')
    })
  }
  function wires() {
    if (edit) {
      switchMode('review')
      selectLayer(selected?.id)
    }
    setTool('select')
    setConnecting(!wiring)
    notify('')
  }
  function connect(link?: string) {
    if (!selected || !canEdit || !review || link === selected.link) return
    if (selected.effect?.bind) {
      notify('此输入框已绑定变量，请选择按钮或热区连线')
      return
    }
    const target = design.pages.find((p) => p.id === link)
    if (link && (!target || link === page.id)) return
    const { link: _, ...base } = selected
    const next = link ? { ...base, link } : base
    if (!changePage({ ...page, elements: page.elements.map((l) => (l === selected ? next : l)) })) return
    notify(target ? '已连接到「' + target.name + '」' : '已移除跳转')
  }
  function save(d: Design, key?: string) {
    if (!canEdit || (!edit && !wiring)) return
    if (new Blob([JSON.stringify(d)]).size > 6 * 1024 * 1024) {
      notify('原型已超过 6 MiB，请减少图片或页面数量。')
      return
    }
    const h = history.current
    if (!key || h.key !== key || Date.now() - h.time > 700) h.before = [...h.before.slice(-49), design]
    h.after = []
    h.key = key
    h.time = Date.now()
    h.expected = d
    onChange(d)
    return true
  }
  function undo(redo = false) {
    const h = history.current
    const d = (redo ? h.after : h.before).pop()
    if (!d || !canEdit) return
    const stack = redo ? h.before : h.after
    notify('')
    stack.push(design)
    h.key = undefined
    h.expected = d
    onChange(d)
  }
  function changePage(p: Page, key?: string) {
    return save({ ...design, pages: design.pages.map((a) => (a.id === p.id ? p : a)) }, key)
  }
  function changeLayer(l: Layer, key?: string) {
    changePage(
      { ...page, elements: page.elements.map((v) => (v.id === l.id ? bound(l, page) : v)) },
      key ? page.id + '/' + l.id + '/' + key : undefined,
    )
  }
  function add(l: Layer) {
    if (page.elements.length >= 300) {
      notify('每页最多支持 300 个图层。')
      return
    }
    changePage({ ...page, elements: [...page.elements, l] })
    selectLayer(l.id)
    setLayers(false)
    setTool('select')
    setInspector(true)
    setInteractions(false)
  }
  function newPage() {
    if (design.pages.length >= 50) return
    const created = makePage(page.device)
    if (!save({ ...design, pages: [...design.pages, created] })) return
    if (wiring) notify('已添加画板，可拖动闪电连接')
    else go(created.id)
  }
  function reveal(layer: Layer) {
    setTool('select')
    selectLayer(layer.id)
    setLayers(false)
    setInspector(true)
    requestAnimationFrame(() =>
      center(page.id, (layer.x + layer.w / 2) / page.width, (layer.y + layer.h / 2) / page.height),
    )
  }
  function copy() {
    if (!selected) return
    const b = selected.behavior
    add(
      bound(
        {
          ...selected,
          ...(b?.kind === 'option' ? { behavior: { kind: 'option' as const, group: b.group } } : {}),
          id: uid(),
          x: selected.x + 16,
          y: selected.y + 16,
        },
        page,
      ),
    )
  }
  function remove() {
    changePage({ ...page, elements: page.elements.filter((l) => l !== selected) })
    selectLayer(undefined)
  }
  function adjustZoom(amount: number) {
    const el = stage.current!
    const ratio = Math.max(0.04, Math.min(3, scale * amount)) / scale
    const x = el.scrollLeft + el.clientWidth / 2,
      y = el.scrollTop + el.clientHeight / 2
    setZoom(scale * ratio)
    requestAnimationFrame(() => el.scrollTo(x * ratio - el.clientWidth / 2, y * ratio - el.clientHeight / 2))
  }
  useEffect(() => {
    const el = stage.current!
    function wheel(e: WheelEvent) {
      if (e.metaKey || e.ctrlKey) {
        e.preventDefault()
        adjustZoom(Math.exp(-e.deltaY * 0.01))
      }
    }
    el.addEventListener('wheel', wheel, { passive: false })
    return () => el.removeEventListener('wheel', wheel)
  }, [scale])
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (
        e.defaultPrevented ||
        e.isComposing ||
        !(e.target instanceof HTMLElement) ||
        e.target.closest('input,textarea,select,[contenteditable="true"],dialog,[role="dialog"]') ||
        document.querySelector('dialog[open],[aria-modal="true"]')
      )
        return
      const mod = e.metaKey || e.ctrlKey
      if (e.key === 'Escape') {
        if (screen.active) {
          if (screen.focus) screen.toggle()
          return
        }
        if (wiring) setConnecting(false)
        else if (zoomMenu) setZoomMenu(false)
        else if (!review) leaveMode()
        else {
          selectLayer(undefined)
          setTool('select')
        }
      }
      if ((!edit && !wiring) || !canEdit) return
      if (mod && e.key.toLowerCase() === 'z') {
        e.preventDefault()
        undo(e.shiftKey)
        return
      }
      if (!selected) return
      if (wiring) {
        if (selected.link && (e.key === 'Delete' || e.key === 'Backspace')) {
          e.preventDefault()
          connect()
        }
        return
      }
      if (mod && e.key.toLowerCase() === 'd') {
        e.preventDefault()
        copy()
        return
      }
      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault()
        remove()
        return
      }
      const n = e.shiftKey ? 10 : 1
      const shift: Record<string, number[]> = {
        ArrowUp: [0, -n],
        ArrowDown: [0, n],
        ArrowLeft: [-n, 0],
        ArrowRight: [n, 0],
      }
      const delta = shift[e.key]
      if (delta) {
        e.preventDefault()
        changeLayer({ ...selected, x: selected.x + delta[0], y: selected.y + delta[1] }, 'move')
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })
  function place(point: Point) {
    if (!canComment || !review || tool !== 'pin') return
    selectPage(point.pageId)
    selectLayer(undefined)
    setTool('select')
    onAddPin(point)
  }
  function startPan(e: PointerEvent<HTMLDivElement>) {
    if (zoomMenu) setZoomMenu(false)
    if (tool !== 'pan' && e.button !== 1) return
    if ((e.target as HTMLElement).closest('button')) return
    e.preventDefault()
    const el = e.currentTarget
    el.setPointerCapture(e.pointerId)
    pan.current = { id: e.pointerId, x: e.clientX + el.scrollLeft, y: e.clientY + el.scrollTop }
    el.classList.add('fp-grabbing')
  }
  function stopPan(e: PointerEvent<HTMLDivElement>) {
    pan.current = null
    e.currentTarget.classList.remove('fp-grabbing')
  }
  function locatePage(target: Page) {
    selectPage(target.id)
    selectLayer(undefined)
    center(target.id, 0.5, 0.5, true)
  }
  function fitPage() {
    const fit = Math.max(
      0.04,
      Math.min((viewport.w - 64) / page.width, (viewport.h - 196) / page.height, 1.3),
    )
    setZoom(fit)
    requestAnimationFrame(() => center(page.id, 0.5, 0.5, true))
  }
  const fullscreen = (
    <Action
      title={screen.active ? '退出全屏' : '全屏'}
      icon={screen.active ? Minimize : Maximize}
      action={screen.toggle}
    />
  )
  const wireButton = canEdit && (
    <Action
      title={wiring ? '结束连线' : '画板连线'}
      icon={Spline}
      active={wiring}
      action={wires}
      className="fp-wiring-action"
    >
      <span>{wiring ? '完成' : '连线'}</span>
    </Action>
  )
  const zoomControls = (
    <div className="fp-group">
      <Action title="缩小" icon={Minus} action={() => adjustZoom(0.8)} />
      <Action title="还原缩放" className="fp-percent" action={() => setZoom(null)}>
        {Math.round(scale * 100)}%
      </Action>
      <Action title="放大" icon={Plus} action={() => adjustZoom(1.25)} />
      {review && (
        <Action title="聚焦当前画板" icon={RectangleVertical} className="fp-focus-page" action={fitPage} />
      )}
      <Action
        title="适配画布"
        className="fp-fit"
        icon={Proportions}
        action={() => {
          setZoom(null)
          requestAnimationFrame(() => center(page.id, 0.5, 0.5, true))
        }}
      />
      {review && fullscreen}
    </div>
  )
  const selectTool = (t: Tool) => {
    setConnecting(false)
    setTool(tool === t ? 'select' : t)
    selectLayer(undefined)
  }
  const tools = (
    <div className="fp-group">
      <Action
        title="选择与检查"
        icon={MousePointer2}
        active={tool === 'select' && !wiring}
        action={() => selectTool('select')}
      />
      <Action title="拖动画布" icon={Hand} active={tool === 'pan'} action={() => selectTool('pan')} />
      {review && wireButton}
      {review && canComment && (
        <Action
          title="添加批注"
          icon={MessageCirclePlus}
          active={tool === 'pin'}
          action={() => selectTool('pin')}
        />
      )}
    </div>
  )
  return (
    <div
      ref={screen.root}
      className={
        'fp-root fp-mode-' +
        mode +
        ' fp-tool-' +
        tool +
        (screen.focus ? ' fp-window' : '') +
        (wiring ? ' fp-wiring' : '')
      }
    >
      {edit && wide && (
        <DesignNav design={design} page={page} selected={selected} go={go} choose={reveal} create={newPage} />
      )}
      <div className="fp-work">
        {!review && (
          <div className="fp-head">
            <Action
              title={backToEdit ? '返回设计' : play ? '退出演示' : '退出设计'}
              icon={ChevronLeft}
              action={leaveMode}
            >
              <span>{backToEdit ? '返回设计' : play ? '退出演示' : '完成'}</span>
            </Action>
            {edit && wide ? (
              <div className="fp-current-page">
                <b>{page.name}</b>{' '}
                <small>
                  {page.width} × {page.height}
                </small>
              </div>
            ) : (
              <select
                aria-label="切换页面"
                disabled={program.busy}
                value={page.id}
                onChange={(e) => (play ? jump(e.target.value) : go(e.target.value))}
              >
                {design.pages.map((p, i) => (
                  <option key={p.id} value={p.id}>
                    {i + 1}. {p.name}
                  </option>
                ))}
              </select>
            )}
            {edit && !wide && (
              <Action title="新建页面" disabled={design.pages.length >= 50} icon={Plus} action={newPage} />
            )}
            <i />
            {edit && wireButton}
            {edit ? (
              <>
                <Action
                  title="缩放控件"
                  className="fp-mobile"
                  active={zoomMenu}
                  icon={ZoomIn}
                  action={() => setZoomMenu(!zoomMenu)}
                />
                <Action
                  title="撤销"
                  icon={Undo2}
                  disabled={!history.current.before.length}
                  action={() => undo()}
                />
                <Action
                  title="重做"
                  icon={Redo2}
                  disabled={!history.current.after.length}
                  action={() => undo(true)}
                />
                <Action title="演示原型" icon={Play} action={() => switchMode('play')} />
                <Action
                  title="设计属性"
                  icon={PanelRight}
                  active={inspector}
                  action={() => {
                    setInspector(!inspector)
                    setZoomMenu(false)
                  }}
                />
              </>
            ) : (
              <>
                <Action
                  title="上一步"
                  icon={Undo2}
                  disabled={!trail.length || program.busy}
                  action={() => {
                    go(trail.at(-1)!)
                    record(trail.slice(0, -1))
                  }}
                />
                <Action
                  title="从头演示"
                  icon={RotateCcw}
                  action={() => {
                    program.reset()
                    setTrial(undefined)
                    notify('')
                    go(design.pages[0].id)
                    record([])
                  }}
                />
                {program.controls}
                <Action title="显示可点击区域" icon={Eye} active={links} action={() => setLinks(!links)} />
                {canEdit && <Action title="设计原型" icon={Pencil} action={() => switchMode('edit')} />}
              </>
            )}
            {fullscreen}
          </div>
        )}
        {wiring && (
          <div className="fp-wirebar" role="group" aria-label="连线设置">
            <Spline size={17} />
            {pages.length === 1 ? (
              <>
                <b>还需要一个目标画板</b>
                <Action title="新增目标画板" icon={Plus} action={newPage}>
                  新建画板
                </Action>
              </>
            ) : selected?.effect?.bind ? (
              <b>输入框已绑定变量，请选择其他图层</b>
            ) : selected ? (
              <>
                <b title={selected.text || selected.id}>
                  {selected.text || selected.icon || kinds[selected.type]}
                </b>
                <span>{selected.behavior?.kind === 'submit' ? '提交后跳转至' : '跳转至'}</span>
                <select
                  aria-label="连线目标画板"
                  value={selected.link ?? ''}
                  onChange={(e) => connect(e.target.value || undefined)}
                >
                  <option value="">拖动闪电或选择画板</option>
                  {pages.map(
                    (p, i) =>
                      p.id !== page.id && (
                        <option key={p.id} value={p.id}>
                          {i + 1}. {p.name}
                        </option>
                      ),
                  )}
                </select>
                {selected.link && <Action title="移除连线" icon={Unlink} action={() => connect()} />}
              </>
            ) : (
              <b>选择图层，拖动闪电到目标画板</b>
            )}
            <i />
            <Action
              title="撤销"
              icon={Undo2}
              disabled={!history.current.before.length}
              action={() => undo()}
            />
            <Action
              title="重做"
              icon={Redo2}
              disabled={!history.current.after.length}
              action={() => undo(true)}
            />
            <Action title="关闭连线" icon={X} action={wires} />
          </div>
        )}
        <div
          ref={stage}
          className="fp-stage"
          onPointerDown={startPan}
          onPointerUp={stopPan}
          onPointerCancel={stopPan}
          onPointerMove={(e) => {
            if (pan.current?.id === e.pointerId)
              e.currentTarget.scrollTo(pan.current.x - e.clientX, pan.current.y - e.clientY)
          }}
          onClick={(e) => {
            if (!(e.target as HTMLElement).closest('.fp-sheet,button') && tool === 'select')
              selectLayer(undefined)
          }}
        >
          <div
            className="fp-world"
            style={{ gap, paddingInline: pad, visibility: viewport.w ? 'visible' : 'hidden' }}
          >
            {pages.map((p, i) => (
              <div
                key={p.id}
                className="fp-frame"
                data-wire-page={p.id}
                data-size={p.width + ' × ' + p.height}
                data-active={page === p || undefined}
                style={{ width: p.width * scale }}
              >
                {review && (
                  <div className="fp-label">
                    <button
                      title={tool === 'pin' ? '在此页中心添加批注' : '定位页面'}
                      onClick={() => {
                        if (tool === 'pin') place({ pageId: p.id, x: 0.5, y: 0.5 })
                        else {
                          selectPage(p.id)
                          selectLayer(undefined)
                          center(p.id, 0.5, 0.5, true)
                        }
                      }}
                    >
                      <span>P-{String(i + 1).padStart(2, '0')}</span>
                      <b>{p.name}</b>
                    </button>
                    <Action title={'演示' + p.name} icon={Play} action={() => switchMode('play', p.id)} />
                  </div>
                )}
                <Artboard
                  page={p}
                  scale={scale}
                  mode={mode}
                  tool={tool}
                  selected={page === p ? selected?.id : undefined}
                  showLinks={links}
                  pins={pins.filter((v) => v.pageId === p.id)}
                  activePin={activePin}
                  choose={(id) => {
                    selectPage(p.id)
                    selectLayer(id)
                    setLayers(false)
                  }}
                  change={changeLayer}
                  trigger={trigger}
                  playback={playback}
                  logic={canvasLogic}
                  input={program.edit}
                  busy={program.busy}
                  feedback={inlineFeedback ? { group: feedbackGroup!, message } : undefined}
                  wiring={wiring}
                  addPin={place}
                  openPin={onPin}
                />
                {review && !wiring && pages[i + 1] && (
                  <Bridge page={p} next={pages[i + 1]} scale={scale} gap={gap} focus={locatePage} />
                )}
              </div>
            ))}
            {review &&
              canEdit &&
              tool === 'select' &&
              pages.length > 1 &&
              selected &&
              !selected.effect?.bind && (
                <Wiring
                  key={page.id + '/' + selected.id}
                  page={page}
                  selected={selected}
                  active={wiring}
                  start={() => setConnecting(true)}
                  connect={connect}
                  pages={pages}
                  scale={scale}
                />
              )}
          </div>
        </div>
        {review && !wiring && viewport.w >= 600 && (
          <>
            {!selected && <FlowMenu pages={pages} page={page} focus={locatePage} />}
            {pages.length > 1 && viewport.w >= 900 && (
              <MiniMap pages={pages} page={page} focus={locatePage} />
            )}
          </>
        )}
        {program.panel}
        {edit && zoomMenu && <div className="fp-mobile fp-zoom-pop">{zoomControls}</div>}
        {((message && !inlineFeedback) || tool === 'pin') && (
          <div className="fp-message" role="status">
            {message || '点击原型中的位置添加批注'}
          </div>
        )}
        {review && !wiring && selected && (
          <Inspect
            key={selected.id}
            model={present(playback, selected).layer}
            above={selected.y + selected.h / 2 > page.height / 2}
            close={() => selectLayer(undefined)}
          />
        )}
        <div className="fp-dock" role="toolbar" aria-label="原型工具">
          {review && tools}
          {!edit && zoomControls}
          {review && (
            <div className="fp-group">
              <Action title="演示原型" icon={Play} className="fp-start" action={() => switchMode('play')}>
                <span>演示</span>
              </Action>
              {canEdit && (
                <Action
                  title="设计原型"
                  icon={Pencil}
                  className="fp-primary"
                  action={() => {
                    switchMode('edit')
                    selectLayer(selected?.id)
                  }}
                >
                  <span>设计</span>
                </Action>
              )}
            </div>
          )}
          {edit && (
            <>
              {tools}
              <div className="fp-group fp-palette">
                {(Object.keys(kinds) as Kind[]).map((k) => (
                  <Action
                    title={'添加' + kinds[k]}
                    key={k}
                    icon={symbols[k]}
                    action={() => add(insert(k, page))}
                  >
                    <span>{kinds[k]}</span>
                  </Action>
                ))}
              </div>
              {zoomControls}
            </>
          )}
        </div>
      </div>
      {edit && inspector && (
        <Suspense fallback={<aside className="fp-inspector" aria-busy="true" />}>
          <Inspector
            connectors={program.connectors}
            preview={preview}
            previewChange={previewChange}
            design={design}
            page={page}
            selected={selected}
            save={save}
            go={go}
            close={() => setInspector(false)}
            changePage={changePage}
            changeLayer={changeLayer}
            select={selectLayer}
            copy={copy}
            remove={remove}
            wide={wide}
            reveal={reveal}
            layers={layers && !wide}
            setLayers={setLayers}
            interactions={interactions}
            setInteractions={setInteractions}
          />
        </Suspense>
      )}
    </div>
  )
}
