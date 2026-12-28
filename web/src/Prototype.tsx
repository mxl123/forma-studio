import { edition } from '@edition'
import type { DesignSession } from './edition'
import {
  lazy,
  Suspense,
  useEffect,
  useLayoutEffect,
  useImperativeHandle,
  type Ref,
  useMemo,
  useRef,
  useState,
  type PointerEvent,
  type ReactNode,
} from 'react'
import {
  ChevronLeft,
  ChevronDown,
  ArrowRightLeft,
  Info,
  BringToFront,
  Group,
  Ungroup,
  Lock,
  EyeOff,
  BoxSelect,
  SendToBack,
  Trash2,
  MousePointerClick,
  Type,
  Square,
  Smile,
  Clipboard,
  ClipboardCopy,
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
  Ellipsis,
  RectangleVertical,
  type LucideIcon,
} from 'lucide-react'
import { CanvasMenu, type CanvasMenuItem } from './CanvasMenu'
import type { CanvasEdits } from './useCanvasEdits'
import type { RunPage } from './pageActions'
import { InlineText, PlacementSurface } from './PlacementSurface'
import { useBoardGesture } from './useBoardGesture'
import { useStageTouch } from './useStageTouch'
import { transferDesign, transferLayers, type BoardTransfer } from './boardTransfer'
import { Modal, CopyButton } from './ui'
import { LayerTools } from './LayerTools'
import {
  layerChange,
  enclosed,
  layerRange,
  members,
  translate,
  pickedIds,
  duplicateLayers,
  units,
  type LayerAction,
  type LayerControls,
} from './layerActions'
import { expanded } from './layerOrder'
import { positioned, onPage, toolKeys, type Placement, type XY } from './placement'
import { Artboard, icons, type Mode, type Pin, type Point, type Tool } from './protoArtboard'
import { DesignNav, symbols } from './DesignNav'
import {
  bound,
  defaults,
  insert,
  kinds,
  makePage,
  type Design,
  type Kind,
  type Layer,
  type Page,
} from './protoData'
import { Bridge, FlowMenu, MiniMap, sourceLabel } from './Flow'
import { MotionControl } from './MotionControl'
import {
  editingFrame,
  focusScroll,
  frame,
  keepPosition,
  revealPosition,
  shortStage,
  toolbarLayout,
  type Viewport,
} from './viewport'
import { activate, createPlayback, present, visible, type Playback } from './behavior'
import { usePrototypeLogic } from './PrototypeLogic'
import { display } from './logic'
import { previewStates, validPreview, type StatePreview } from './previewStates'
import { useCanvasFullscreen } from './useCanvasFullscreen'
import { Wiring } from './Wiring'
import './prototype.css'
import './interaction.css'
import './presentation.css'

const IconPalette = lazy(async () => ({ default: (await import('./IconPalette')).IconPalette }))
const Inspector = lazy(async () => ({ default: (await import('./protoInspector')).Inspector }))
export { makePrototype, type Design } from './protoData'
export type PrototypeProps = {
  guideButton?: ReactNode
  designSession?: DesignSession
  projectId?: string
  design: Design
  edits?: CanvasEdits
  canEdit: boolean
  canComment: boolean
  pins: Pin[]
  activePin?: string
  onPin: (id: string) => void
  onAddPin: (point: Point) => void
  onImmersive: (yes: boolean, mode: Mode) => void
  onPage?: (id: string) => void
  focusPage?: { id: string; tick: number; layer?: string; mode?: Mode }
  onLayer?: (ids: string[]) => void
  layerControls?: Ref<LayerControls>
}
type ButtonProps = {
  title: string
  children?: ReactNode
  icon?: LucideIcon
  action: (button: HTMLButtonElement) => void
  shortcut?: string
  active?: boolean
  disabled?: boolean
  className?: string
}
function Action({
  title,
  children,
  icon: Icon,
  action,
  active,
  disabled,
  shortcut,
  className = '',
}: ButtonProps) {
  return (
    <button
      type="button"
      title={shortcut ? title + ' (' + shortcut + ')' : title}
      aria-keyshortcuts={shortcut}
      aria-label={title}
      aria-pressed={active}
      disabled={disabled}
      className={'fp-action ' + className + (active ? ' is-current' : '')}
      onClick={(e) => action(e.currentTarget)}
    >
      {Icon && <Icon size={18} strokeWidth={1.85} />}
      {children}
    </button>
  )
}
function ToolbarMenu({
  title,
  items,
  above = false,
  active,
}: {
  title: string
  items: (CanvasMenuItem | null)[]
  above?: boolean
  active?: LucideIcon
}) {
  const [anchor, setAnchor] = useState<{ x: number; y: number; trigger: HTMLButtonElement }>()
  const Icon = active ?? Ellipsis
  return (
    <>
      <button
        type="button"
        title={title}
        aria-label={title}
        aria-haspopup="menu"
        aria-expanded={!!anchor}
        className={'fp-action' + (anchor || active ? ' is-current' : '')}
        onClick={(e) => {
          const trigger = e.currentTarget
          const box = trigger.getBoundingClientRect()
          setAnchor(anchor ? undefined : { trigger, x: box.right, y: above ? box.top - 3 : box.bottom + 3 })
        }}
      >
        <Icon size={18} strokeWidth={1.85} aria-hidden="true" />
      </button>
      {anchor && <CanvasMenu {...anchor} items={items} label={title} close={() => setAnchor(undefined)} />}
    </>
  )
}
const layerKinds = Object.keys(kinds) as Kind[]
function Inspect({ model, above, close }: { model: Layer; above: boolean; close: () => void }) {
  const [copied, setCopied] = useState(false)
  const [manual, setManual] = useState(false)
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
      {manual ? (
        <textarea
          autoFocus
          readOnly
          aria-label="手动复制样式"
          value={css}
          rows={3}
          onFocus={(e) => e.currentTarget.select()}
          onBlur={() => setManual(false)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.preventDefault()
              e.stopPropagation()
              setManual(false)
            }
          }}
        />
      ) : (
        <>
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
                setManual(true)
              }
            }}
            icon={Copy}
          >
            {copied ? '已复制' : 'CSS'}
          </Action>
        </>
      )}
      <Action title="取消选择" icon={X} action={close} />
    </div>
  )
}

type CanvasZoom = number | null | { scale: number; gap: number; left: number; top: number }

export function Prototype(props: PrototypeProps) {
  const { design, edits, onImmersive, onAddPin, onPin, canEdit, canComment, pins, activePin, focusPage } =
    props
  const DesignTools = edition.slots.designTools
  const [mode, setMode] = useState<Mode>('review')
  const [playSession, replay] = useState(0)
  const [tool, setTool] = useState<Tool>('select')
  const [viewport, measure] = useState<Viewport>({ w: 0, h: 0 })
  const [zoom, setZoom] = useState<CanvasZoom>(null)
  const [space, holdSpace] = useState(false)
  const [fitReference, setFitReference] = useState('')
  const [pageId, selectPage] = useState(focusPage?.id ?? design.pages[0].id)
  const [selection, setSelection] = useState<string[]>([])
  const anchor = useRef<string | undefined>(undefined)
  function selectLayer(id?: string) {
    anchor.current = id
    setSelection(id ? [id] : [])
  }
  const [wide, setWide] = useState(() => window.innerWidth > 1280)
  useEffect(() => {
    const desktop = matchMedia('(min-width:1281px)')
    const resize = () => {
      setWide(desktop.matches)
      setLayers(false)
    }
    const small = matchMedia('(max-width: 1024px)')
    const updateInspector = () => setInspector(!small.matches)
    resize()
    updateInspector()
    desktop.addEventListener('change', resize)
    small.addEventListener('change', updateInspector)
    return () => {
      desktop.removeEventListener('change', resize)
      small.removeEventListener('change', updateInspector)
    }
  }, [])
  const [inspector, setInspector] = useState(() => window.innerWidth > 1024)
  const [interactions, setInteractions] = useState(false)
  const [preview, setPreview] = useState<StatePreview>(() => new Map())
  const [layers, setLayers] = useState(false)
  const [links, setLinks] = useState(false)
  const [placement, prepare] = useState<Placement>()
  const [inline, writeInline] = useState<{ pageId: string; model: Layer; existing: boolean }>()
  const textDraft = useRef('')
  const [recovered, recover] = useState<string>()
  const [library, showIcons] = useState<HTMLElement>()
  const [menu, showMenu] = useState<{ x: number; y: number; at: XY; inside: boolean }>()
  const [clip, copyLayer] = useState<Layer[]>()
  const workspace = useRef<HTMLDivElement>(null)
  const { compact, visibleKinds } = toolbarLayout(viewport.w, layerKinds.length)
  const [trail, record] = useState<string[]>([])
  const [message, notify] = useState('')
  const screen = useCanvasFullscreen(notify)
  const [connecting, setConnecting] = useState(false)
  const defaults = useMemo(() => createPlayback(design), [design])
  const priorEdit = useRef<
    { id: string; ids: string[]; zoom: CanvasZoom; x: number; y: number; inspector: boolean } | undefined
  >(undefined)
  const [feedbackGroup, setFeedbackGroup] = useState<string>()
  const [trial, setTrial] = useState<Playback>()
  const stage = useRef<HTMLDivElement>(null)
  const pan = useRef<{ x: number; y: number; id: number } | null>(null)
  const review = mode === 'review',
    edit = mode === 'edit',
    play = mode === 'play'
  const program = usePrototypeLogic({ design, projectId: props.projectId, stage, play, notify })
  const wiring = connecting && canEdit && !play && tool === 'select'
  const editingLayers = edit && !wiring
  const overview = review || wiring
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
  const items = useMemo(() => (page.id === pageId ? members(page, selection) : []), [page, pageId, selection])
  const ids = useMemo(() => items.map((l) => l.id), [items])
  const selected = items.length === 1 ? items[0] : undefined
  const multi = items.length > 1
  const locked = items.some((l) => l.locked)
  const special = multi || locked || !!selected?.hidden
  useEffect(() => props.onLayer?.(ids), [ids, props.onLayer])
  const controls: LayerControls = { ids, select: selectFromList, run: runLayers }
  useImperativeHandle(props.layerControls, () => controls)
  const gesture = useBoardGesture({
    page,
    pages: design.pages,
    focus: (id) => {
      selectPage(id)
      selectLayer(undefined)
      setInteractions(false)
    },
    transfer,
    ids,
    enabled: editingLayers && canEdit && !placement && !inline && (tool === 'select' || tool === 'marquee'),
    marquee: tool === 'marquee',
    choose: (next) => {
      setSelection(next)
      anchor.current = next.at(-1)
      setLayers(false)
      if (next.length > 1) setInteractions(false)
    },
    commit: (next) => changePage(next),
    selectable: (l) => display(canvasLogic, l).show,
    finish: () => {
      if (tool === 'marquee') setTool('select')
    },
  })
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
  const pages = play ? [page] : design.pages
  const multiple = edit && pages.length > 1
  const landing = gesture.drop?.result
  const targetPreview = typeof landing === 'object' ? landing : undefined
  const presenting = play && screen.presentation
  const fixed = typeof zoom === 'object' ? zoom : null
  const manual = typeof zoom === 'number' ? zoom : null
  const { gap, pad, scale } = fixed
    ? { ...fixed, pad: undefined }
    : multiple
      ? editingFrame(viewport, pages, fitReference, manual)
      : frame(viewport, pages, review, manual, play, presenting)
  const touch = useStageTouch({
    scale,
    fit: play ? frame(viewport, pages, false, null, true, presenting).scale : undefined,
    swipe: play || (review && tool === 'select' && !wiring) || tool === 'pin',
    setScale: setZoom,
    cancel: () => {
      gesture.cancel()
      if (edit) {
        selectPage(page.id)
        setSelection(selection)
        anchor.current = selection.at(-1)
      }
      pan.current = null
      stage.current?.classList.remove('fp-grabbing')
    },
  })
  const hint =
    presenting && !screen.tools && zoom === null ? revealPosition(viewport, page, scale) : undefined

  function currentView() {
    const sheet = stage.current?.querySelector('.fp-sheet')?.getBoundingClientRect()
    return sheet && viewport.w ? { scale, gap, left: sheet.left, top: sheet.top } : null
  }

  // Review and edit have different sidebars, headers and board labels. Measure
  // the new layout before paint and keep the first sheet (and thus the row)
  // at its previous screen position, even when the user has panned past it.
  useLayoutEffect(() => {
    if (!fixed) return
    const el = stage.current!
    const world = el.querySelector<HTMLElement>('.fp-world')!
    const sheet = world.querySelector<HTMLElement>('.fp-sheet')!.getBoundingClientRect()
    const row = world.getBoundingClientRect()
    const x = keepPosition(fixed.left - sheet.left - el.scrollLeft, row.width, el.clientWidth, 18)
    const y = keepPosition(fixed.top - sheet.top - el.scrollTop, row.height, el.clientHeight, 18)
    world.style.setProperty(
      '--fp-inset',
      `${y.before}px ${x.after}px ${Math.max(91, y.after)}px ${x.before}px`,
    )
    el.scrollTo(x.scroll, y.scroll)
    return () => {
      world.style.removeProperty('--fp-inset')
    }
  }, [fixed])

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
    if (edits?.external) {
      if (selection.length !== ids.length) setSelection(ids)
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
    // Layer IDs can be repeated on copied pages. Never apply a pending edit to a fallback page.
    if (inline && (inline.pageId !== page.id || !canEdit)) {
      if (textDraft.current && textDraft.current !== inline.model.text) recover(textDraft.current)
      writeInline(undefined)
    }
    if (page.id !== pageId) go(page.id)
  }, [page.id, pageId, canEdit, inline])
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
  // Navigation from the project sidebar may also mount the prototype from the document tab.
  const launched = useRef<PrototypeProps['focusPage']>(undefined)
  useLayoutEffect(() => {
    if (!focusPage?.mode || launched.current === focusPage) return
    launched.current = focusPage
    if (focusPage.mode === 'edit' && !canEdit) return
    if (!design.pages.some((p) => p.id === focusPage.id)) return
    lastRequest.current = focusPage
    lastPin.current = activePin
    if (focusPage.mode === 'edit' && backToEdit) leaveMode()
    else switchMode(focusPage.mode, focusPage.id)
  }, [focusPage])
  // A thread can trigger both navigation and pin focus. Issue one scroll,
  // otherwise two competing smooth scrolls can leave half a phone offscreen.
  useEffect(() => {
    if (!viewport.w || !review) return
    const pin = pins.find((p) => p.id === activePin)
    if (lastRequest.current === focusPage && lastPin.current === activePin) {
      if (fixed) return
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
    if (item) {
      disarm()
      setTool('select')
    }
    const x = item ? (item.x + item.w / 2) / target.width : pin?.x
    const y = item ? (item.y + item.h / 2) / target.height : pin?.y
    const timer = requestAnimationFrame(() => {
      lastRequest.current = focusPage
      lastPin.current = activePin
      center(target.id, x, y, !pin && !item)
    })
    return () => cancelAnimationFrame(timer)
  }, [activePin, focusPage?.tick, focusPage?.id, viewport.w, viewport.h])
  function disarm() {
    prepare(undefined)
    showIcons(undefined)
    showMenu(undefined)
  }
  function go(id: string) {
    disarm()
    setFitReference(id)
    writeInline(undefined)
    notify('')
    selectPage(id)
    selectLayer(undefined)
    setLayers(false)
    if (!edit) setZoom(null)
    if (edit && design.pages.length > 1) requestAnimationFrame(() => center(id))
    else stage.current?.scrollTo(0, 0)
  }
  function closeInspector() {
    setInspector(false)
    screen.root.current?.querySelector<HTMLButtonElement>('.fp-head [aria-label="设计属性"]')?.focus()
  }
  function leaveMode() {
    const origin = priorEdit.current
    if (!backToEdit || !origin || !design.pages.some((p) => p.id === origin.id)) {
      switchMode('review')
      return
    }
    switchMode('edit', origin.id)
    setSelection(origin.ids)
    setZoom(origin.zoom)
    setInspector(origin.inspector)
    requestAnimationFrame(() => stage.current?.scrollTo(origin.x, origin.y))
  }
  function switchMode(next: Mode, id = page.id) {
    const view = !play && next !== 'play' && id === page.id ? currentView() : null
    priorEdit.current =
      edit && next === 'play'
        ? {
            id: page.id,
            ids,
            zoom,
            x: stage.current?.scrollLeft ?? 0,
            y: stage.current?.scrollTop ?? 0,
            inspector,
          }
        : undefined
    program.reset()
    if (next === 'review') setPreview(new Map())
    setMode(next)
    holdSpace(false)
    setConnecting(false)
    setTrial(undefined)
    notify('')
    setTool('select')
    record([])
    setLinks(false)
    if (next === 'play' && !play) screen.startPlay()
    if (play && next !== 'play') screen.endPlay()
    onImmersive(next !== 'review', next)
    if (view) {
      disarm()
      setZoom(view)
      setLayers(false)
      if (next === 'review') selectLayer(undefined)
    } else {
      setZoom(null)
      go(id)
      if (next !== 'play') requestAnimationFrame(() => center(id))
    }
    if (next === 'edit') {
      setInspector(window.innerWidth > 1024)
      if (review && id === page.id) setSelection(expanded(page, ids))
    }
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
    disarm()
    setTool('select')
    if (edit && wiring) setSelection(expanded(page, ids))
    setConnecting(!wiring)
    notify('')
  }
  function editBoard() {
    if (edit) wires()
    else switchMode('edit')
  }
  function editLink(source: Page, layer: Layer) {
    if (!canEdit || !review || layer.locked || layer.hidden || !layer.link || layer.effect?.bind) return
    disarm()
    setTool('select')
    selectPage(source.id)
    selectLayer(layer.id)
    setConnecting(true)
  }
  const chooseLink = canEdit && tool === 'select' ? editLink : undefined
  function connect(link?: string) {
    if (!selected || selected.hidden || selected.locked || !canEdit || !wiring || link === selected.link)
      return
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
    return edits?.save(d, key)
  }
  function transfer(result: BoardTransfer | string) {
    if (!canEdit || !edit || !edits) return
    if (typeof result === 'string') {
      notify(result)
      return
    }
    const { from, to, ids: next, box } = result
    if (!edits.save(transferDesign(design, result), undefined, { from: from.id, to: to.id })) return
    selectPage(to.id)
    setSelection(next)
    anchor.current = next.at(-1)
    setLayers(false)
    setInteractions(false)
    const selfLink = to.elements.some((l) => next.includes(l.id) && l.link === to.id)
    notify('已移至「' + to.name + '」' + (selfLink ? '，请核对指向当前画板的跳转。' : ''))
    requestAnimationFrame(() =>
      center(to.id, (box.x + box.w / 2) / to.width, (box.y + box.h / 2) / to.height),
    )
  }
  function undo(redo = false) {
    if (!canEdit) return
    notify('')
    const id = edits?.undo(redo)
    if (id === page.id) setZoom(currentView())
    else if (id) {
      go(id)
      if (review) requestAnimationFrame(() => center(id, 0.5, 0.5, true))
    }
  }
  const runPage: RunPage = (id, action) => {
    if (action === 'open') return go(id)
    if (action === 'play') return switchMode('play', id)
    if (!canEdit || !edit || action === 'edit') return
    const next = edits?.page(id, action)
    if (!next || typeof action === 'object') return
    if (next === page.id || (action === 'delete' && id !== page.id)) return
    go(next)
  }
  function changePage(p: Page, key?: string) {
    return save({ ...design, pages: design.pages.map((a) => (a.id === p.id ? p : a)) }, key)
  }
  function changeLayer(l: Layer, key?: string) {
    if (page.elements.find((item) => item.id === l.id)?.locked) return
    changePage(
      { ...page, elements: page.elements.map((v) => (v.id === l.id ? bound(l, page) : v)) },
      key ? page.id + '/' + l.id + '/' + key : undefined,
    )
  }
  function add(l: Layer, target: Page = page) {
    if (!edit || !canEdit) return false
    if (target.elements.length >= 300) {
      notify('每页最多支持 300 个图层。')
      return false
    }
    if (!changePage({ ...target, elements: [...target.elements, l] })) return false
    disarm()
    selectPage(target.id)
    selectLayer(l.id)
    setLayers(false)
    setTool('select')
    if ((screen.root.current?.clientWidth ?? 0) > 1024) setInspector(true)
    setInteractions(false)
    return true
  }
  function newPage() {
    if (design.pages.length >= 50) return
    const created = makePage(page.device)
    if (!canEdit || (!edit && !wiring)) return
    if (
      !edits?.save({ ...design, pages: [...design.pages, created] }, undefined, {
        from: page.id,
        to: wiring ? page.id : created.id,
      })
    )
      return
    if (wiring) {
      setZoom(currentView())
      notify('已添加画板，可拖动闪电连接')
    } else go(created.id)
  }
  function reveal(layer: Layer) {
    disarm()
    setTool('select')
    selectLayer(layer.id)
    setLayers(false)
    setInspector(true)
    requestAnimationFrame(() =>
      center(page.id, (layer.x + layer.w / 2) / page.width, (layer.y + layer.h / 2) / page.height),
    )
  }
  function selectFromList(id: string, additive: boolean, range: boolean, single = false, order?: string[]) {
    const target = page.elements.find((l) => l.id === id)
    if (!target) return
    disarm()
    setTool('select')
    let next = pickedIds(page, ids, id, additive, single)
    if (range) {
      next = expanded(page, layerRange(order ?? page.elements.map((l) => l.id), anchor.current, id))
      if (additive) next = [...new Set([...ids, ...next])]
    } else anchor.current = id
    setSelection(next)
    if (next.length > 1) setInteractions(false)
    if (!target.hidden)
      requestAnimationFrame(() =>
        center(page.id, (target.x + target.w / 2) / page.width, (target.y + target.h / 2) / page.height),
      )
  }
  function runLayers(targets: string[], action: LayerAction) {
    if (!canEdit || play || !edits) return
    const sources = members(page, targets)
    if (!sources.length) return
    if (action === 'duplicate') {
      if (!sources.some((l) => l.locked)) duplicate(sources)
      return
    }
    if (typeof action === 'object' && 'name' in action && sources[0].name !== action.previous) {
      notify('协作者已更改图层名，请核对后重试')
      return
    }
    const next = layerChange(page, targets, action)
    if (next === page) return
    if (!edits.save({ ...design, pages: design.pages.map((p) => (p === page ? next : p)) })) return
    disarm()
    setTool('select')
    if (action === 'delete' || action === 'hide') setSelection(ids.filter((id) => !targets.includes(id)))
    else if (
      action === 'group' ||
      action === 'ungroup' ||
      action === 'front' ||
      action === 'back' ||
      (typeof action === 'object' && 'target' in action)
    )
      setSelection(targets)
  }
  function duplicate(sources: Layer[], at?: XY) {
    if (!canEdit || play || !edits) return false
    const result = duplicateLayers(design, page, sources, at)
    if (!result) {
      notify(
        page.elements.length + sources.length > 300 ? '每页最多支持 300 个图层。' : '选区超出当前画板尺寸。',
      )
      return false
    }
    if (!edits.save({ ...design, pages: design.pages.map((p) => (p === page ? result.page : p)) }))
      return false
    disarm()
    setSelection(result.ids)
    setTool('select')
    setInteractions(false)
    return true
  }
  function copy() {
    runLayers(ids, 'duplicate')
  }
  function remove() {
    runLayers(ids, 'delete')
  }
  function arm(type: Kind, anchor?: HTMLElement) {
    disarm()
    setTool('select')
    selectLayer(undefined)
    if ((screen.root.current?.clientWidth ?? 0) <= 1024) setInspector(false)
    if (type === 'icon') {
      if (!library) {
        const button =
          anchor ??
          workspace.current?.querySelector<HTMLElement>(
            '.fp-palette [aria-label="添加图标"], .fp-palette [aria-haspopup="menu"]',
          )
        if (button) showIcons(button)
      }
    } else if (placement?.type !== type) prepare({ type })
  }
  function put(layer: Layer, target: Page = page) {
    if (layer.type !== 'text') {
      add(layer, target)
      return
    }
    disarm()
    selectLayer(undefined)
    setTool('select')
    textDraft.current = ''
    selectPage(target.id)
    writeInline({ pageId: target.id, model: layer, existing: false })
  }
  function editText(layer: Layer) {
    if (!edit || !canEdit || layer.locked || layer.hidden || layer.type !== 'text' || layer.effect?.text)
      return
    disarm()
    setTool('select')
    selectLayer(layer.id)
    textDraft.current = ''
    writeInline({ pageId: page.id, model: layer, existing: true })
  }
  function acceptText(layer?: Layer) {
    writeInline(undefined)
    if (!layer || !inline) return
    if (inline.pageId !== page.id || !canEdit) {
      recover(layer.text)
      return
    }
    if (!inline.existing) {
      if (!add(layer)) recover(layer.text)
      return
    }
    const current = page.elements.find((l) => l.id === layer.id)
    if (
      !current ||
      current.locked ||
      current.hidden ||
      current.type !== 'text' ||
      current.effect?.text ||
      current.text !== inline.model.text
    ) {
      if (add({ ...insert('text', page), x: layer.x, y: layer.y, w: layer.w, h: layer.h, text: layer.text }))
        notify('原图层已变化，已将文字另存为新图层')
      else recover(layer.text)
      return
    }
    changeLayer({ ...current, text: layer.text, h: layer.h })
  }
  function dropIcon(icon: string, x: number, y: number) {
    const sheet = document.elementFromPoint(x, y)?.closest<HTMLElement>('.fp-sheet')
    const target = pages.find((p) => p.id === sheet?.dataset.page)
    if (!sheet || !target || !stage.current?.contains(sheet)) return false
    const at = onPage(target, sheet.getBoundingClientRect(), { x, y })
    return add(positioned({ ...insert('icon', target), icon }, target, at), target)
  }
  function adjustZoom(amount: number, pointer?: XY) {
    const el = stage.current!
    const ratio = Math.max(0.04, Math.min(3, scale * amount)) / scale
    const view = el.getBoundingClientRect()
    const x = pointer?.x ?? view.left + view.width / 2
    const y = pointer?.y ?? view.top + view.height / 2
    const hovered = document.elementFromPoint(x, y)?.closest<HTMLElement>('.fp-sheet')
    const sheet =
      hovered && el.contains(hovered)
        ? hovered
        : el.querySelector<HTMLElement>('.fp-frame[data-active] .fp-sheet')
    const before = sheet?.getBoundingClientRect()
    setZoom(scale * ratio)
    requestAnimationFrame(() => {
      if (!sheet?.isConnected || !before?.width || !before.height) return
      const after = sheet.getBoundingClientRect()
      el.scrollBy(
        after.left + ((x - before.left) * after.width) / before.width - x,
        after.top + ((y - before.top) * after.height) / before.height - y,
      )
    })
  }
  useEffect(() => {
    const el = stage.current!
    function wheel(e: WheelEvent) {
      if (e.metaKey || e.ctrlKey) {
        e.preventDefault()
        adjustZoom(Math.exp(-e.deltaY * 0.01), { x: e.clientX, y: e.clientY })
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
        ('popover' in HTMLElement.prototype && document.querySelector('[popover]:popover-open')) ||
        document.querySelector('dialog[open],[aria-modal="true"]')
      )
        return
      const mod = e.metaKey || e.ctrlKey
      if (
        !play &&
        e.code === 'Space' &&
        !mod &&
        !e.altKey &&
        !e.target.closest('button:focus-visible,[role="button"]:focus-visible')
      ) {
        e.preventDefault()
        holdSpace(true)
        return
      }
      if (e.key === 'Escape') {
        if (menu || library || placement || tool !== 'select') {
          disarm()
          setTool('select')
          e.preventDefault()
          return
        }
        if (wiring) {
          wires()
          return
        }
        if (edit && inspector && (screen.root.current?.clientWidth ?? 0) <= 1024) {
          closeInspector()
          e.preventDefault()
          return
        }
        if (edit && multi) {
          selectLayer()
          return
        }
        if (screen.active) {
          if (screen.focus) screen.toggle(play)
          return
        }
        if (!review) leaveMode()
        else {
          selectLayer(undefined)
          setTool('select')
        }
      }
      if (!canEdit || play) return
      if (mod && e.key.toLowerCase() === 'z') {
        e.preventDefault()
        undo(e.shiftKey)
        return
      }
      if (!edit && !wiring) return
      if (e.target.closest('.page-row') && (e.key === 'Delete' || e.key === 'Backspace')) return
      if (wiring) {
        if (selected?.link && (e.key === 'Delete' || e.key === 'Backspace')) {
          e.preventDefault()
          connect()
        }
        return
      }
      if (edit && !mod && !e.altKey && !e.repeat) {
        const key = e.key.toUpperCase()
        const kind = (Object.keys(toolKeys) as Kind[]).find((k) => toolKeys[k] === key)
        if (kind) {
          e.preventDefault()
          arm(kind)
          return
        }
        if (key === 'M') {
          e.preventDefault()
          selectTool('marquee')
          return
        }
        if (key === 'V') {
          e.preventDefault()
          selectTool('select')
          return
        }
      }
      if (edit && mod && e.key.toLowerCase() === 'v' && clip) {
        e.preventDefault()
        duplicate(clip)
        return
      }
      if (edit && mod && e.key.toLowerCase() === 'a') {
        e.preventDefault()
        disarm()
        setTool('select')
        setSelection(
          enclosed(page, { x: 0, y: 0, w: page.width, h: page.height }, (l) => display(canvasLogic, l).show),
        )
        return
      }
      if (!items.length) return
      if (edit && mod && e.key.toLowerCase() === 'g') {
        e.preventDefault()
        runLayers(ids, e.shiftKey ? 'ungroup' : 'group')
        return
      }
      if (edit && mod && e.key.toLowerCase() === 'c') {
        e.preventDefault()
        copyLayer(items)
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
        const next = translate(page, items, delta[0], delta[1])
        if (next !== page) changePage(next, page.id + '/move/' + ids.join(','))
      }
    }
    const release = (e: KeyboardEvent) => {
      if (e.code === 'Space') holdSpace(false)
    }
    const reset = () => holdSpace(false)
    window.addEventListener('keydown', key)
    window.addEventListener('keyup', release)
    window.addEventListener('blur', reset)
    return () => {
      window.removeEventListener('keydown', key)
      window.removeEventListener('keyup', release)
      window.removeEventListener('blur', reset)
    }
  })
  function place(point: Point) {
    if (!canComment || !review || tool !== 'pin') return
    selectPage(point.pageId)
    selectLayer(undefined)
    setTool('select')
    onAddPin(point)
  }
  function startPan(e: PointerEvent<HTMLDivElement>) {
    const empty = edit && !(e.target as Element).closest('.fp-sheet,.fp-label')
    if (e.button === 2 || e.ctrlKey || (!space && !empty && tool !== 'pan' && e.button !== 1)) return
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
  function openMenu(x: number, y: number, node: HTMLElement) {
    const sheet = node.closest<HTMLElement>('.fp-sheet')
    const target = design.pages.find((p) => p.id === sheet?.dataset.page) ?? page
    const id = node.closest<HTMLElement>('[data-layer]')?.dataset.layer
    const at = sheet
      ? onPage(target, sheet.getBoundingClientRect(), { x, y })
      : { x: target.width / 2, y: target.height / 2 }
    disarm()
    setTool('select')
    selectPage(target.id)
    if (!editingLayers || !id) selectLayer(id)
    else if (target !== page || !ids.includes(id)) setSelection(expanded(target, [id]))
    showMenu({ x, y, at, inside: !!sheet })
  }
  function actions(ctx: NonNullable<typeof menu>) {
    const options: (CanvasMenuItem | null)[] = []
    const mod = /Mac|iPad|iPhone/.test(navigator.platform) ? '⌘' : 'Ctrl+'
    const at = ctx.at
    const focus = { label: '适配当前画板', icon: Proportions, action: fitPage }
    const preview = { label: '演示此页', icon: Play, action: () => switchMode('play') }
    if (overview) {
      options.push(preview)
      if (canEdit) options.push({ label: '编辑画板', icon: Pencil, action: editBoard })
      if (canComment && ctx.inside && !wiring)
        options.push({
          label: '在此批注',
          icon: MessageCirclePlus,
          action: () => onAddPin({ pageId: page.id, x: at.x / page.width, y: at.y / page.height }),
        })
      if (canEdit && selected && !selected.locked && !selected.hidden && !selected.effect?.bind)
        options.push({ label: wiring ? '结束连线' : '画板连线', icon: Spline, action: wires })
      options.push(null, focus)
      return options
    }
    if (items.length) {
      const block = expanded(page, ids)
      const orderLocked = members(page, block).some((l) => l.locked)
      if (multiple) options.push(moveItem)
      if (selected && !locked) {
        if (selected.type === 'text' && !selected.effect?.text)
          options.push({ label: '编辑文本', icon: Type, action: () => editText(selected) })
        options.push({
          label: '设置交互',
          icon: MousePointerClick,
          action: () => {
            setInspector(true)
            setLayers(false)
            setInteractions(true)
          },
        })
        if (!selected.effect?.bind) options.push({ label: '画板连线', icon: Spline, action: wires })
      }
      if (multi && units(items).length > 1)
        options.push({
          label: '组合',
          icon: Group,
          action: () => runLayers(ids, 'group'),
          disabled: locked,
          shortcut: mod + 'G',
        })
      if (items.some((l) => l.groupId))
        options.push({
          label: '取消组合',
          icon: Ungroup,
          action: () => runLayers(ids, 'ungroup'),
          disabled: orderLocked,
          shortcut: mod + '⇧G',
        })
      options.push(
        null,
        { label: '复制', icon: ClipboardCopy, action: () => copyLayer(items), shortcut: mod + 'C' },
        {
          label: '创建副本',
          icon: Copy,
          action: copy,
          shortcut: mod + 'D',
          disabled: locked || page.elements.length + items.length > 300,
        },
      )
      if (clip)
        options.push({
          label: '粘贴到此处',
          icon: Clipboard,
          action: () => duplicate(clip, at),
          shortcut: mod + 'V',
        })
      options.push(
        null,
        {
          label: '置于顶层',
          icon: BringToFront,
          disabled: orderLocked || page.elements.slice(-block.length).every((l) => block.includes(l.id)),
          action: () => runLayers(block, 'front'),
        },
        {
          label: '置于底层',
          icon: SendToBack,
          disabled: orderLocked || page.elements.slice(0, block.length).every((l) => block.includes(l.id)),
          action: () => runLayers(block, 'back'),
        },
        null,
        {
          label: locked ? '解锁' : '锁定',
          icon: Lock,
          action: () => runLayers(ids, locked ? 'unlock' : 'lock'),
        },
        { label: '隐藏', icon: EyeOff, action: () => runLayers(ids, 'hide') },
        { label: '删除图层', icon: Trash2, action: remove, disabled: locked, danger: true, shortcut: '⌫' },
        null,
        {
          label: '画板操作',
          icon: RectangleVertical,
          action: () => {
            selectLayer(undefined)
            showMenu(ctx)
          },
        },
      )
      return options
    }
    if (ctx.inside) {
      options.push(
        {
          label: '在此添加文本',
          icon: Type,
          action: () => put(positioned(insert('text', page), page, at)),
          shortcut: 'T',
        },
        {
          label: '在此添加矩形',
          icon: Square,
          action: () => put(positioned(insert('rect', page), page, at)),
          shortcut: 'R',
        },
        { label: '图标库', icon: Smile, action: () => arm('icon'), shortcut: 'O' },
      )
      if (clip)
        options.push({
          label: '粘贴到此处',
          icon: Clipboard,
          action: () => duplicate(clip, at),
          shortcut: mod + 'V',
        })
      options.push(null)
    }
    options.push(
      {
        label: '撤销',
        icon: Undo2,
        action: () => undo(),
        shortcut: mod + 'Z',
        disabled: !edits?.canUndo,
      },
      {
        label: '重做',
        icon: Redo2,
        action: () => undo(true),
        shortcut: mod + '⇧Z',
        disabled: !edits?.canRedo,
      },
      null,
      preview,
      focus,
    )
    return options
  }
  const retryItem = screen.retry ? { label: '重新请求全屏', icon: Maximize, action: screen.retry } : null
  const fullscreenItem = {
    label: screen.focus ? '恢复工具栏' : screen.active ? '退出全屏' : '全屏',
    icon: screen.active ? Minimize : Maximize,
    action: () => screen.toggle(play),
  }
  const fitCanvas = () => {
    setFitReference(page.id)
    setZoom(null)
    requestAnimationFrame(() => center(page.id, 0.5, 0.5, true))
  }
  const restart = () => {
    replay((n) => n + 1)
    program.reset()
    setTrial(undefined)
    notify('')
    go(design.pages[0].id)
    record([])
  }
  const zoomItems: CanvasMenuItem[] = [
    { label: '放大', icon: Plus, keepOpen: true, action: () => adjustZoom(1.25) },
    { label: '缩小', icon: Minus, keepOpen: true, action: () => adjustZoom(0.8) },
    { label: '还原缩放 · ' + Math.round(scale * 100) + '%', icon: RotateCcw, action: () => setZoom(null) },
    { label: '适配画布', icon: Proportions, action: fitCanvas },
  ]
  const wireItem = canEdit ? { label: wiring ? '结束连线' : '画板连线', icon: Spline, action: wires } : null
  const moveItem =
    multiple && canEdit && items.length
      ? {
          label: '移到其他画板',
          icon: ArrowRightLeft,
          disabled: locked,
          choices: () =>
            pages.flatMap((p, i) =>
              p === page
                ? []
                : [
                    {
                      label: `${i + 1}. ${p.name}`,
                      detail: `${p.width} × ${p.height}`,
                      action: () => transfer(transferLayers(page, p, ids)),
                    },
                  ],
            ),
        }
      : null
  const fullMenu = compact && (editingLayers || (play && viewport.w <= 520))
  const fullscreen = (
    <Action title={fullscreenItem.label} icon={fullscreenItem.icon} action={fullscreenItem.action} />
  )
  const wireButton = wireItem && (
    <Action
      title={wireItem.label}
      icon={wireItem.icon}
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
      <Action title="还原缩放" className="fp-percent" action={fitCanvas}>
        {Math.round(scale * 100)}%
      </Action>
      <Action title="放大" icon={Plus} action={() => adjustZoom(1.25)} />
      {overview && (
        <Action title="聚焦当前画板" icon={RectangleVertical} className="fp-focus-page" action={fitPage} />
      )}
      <Action title="适配画布" className="fp-fit" icon={Proportions} action={fitCanvas} />
      {overview && fullscreen}
    </div>
  )
  const selectTool = (t: Tool) => {
    disarm()
    setConnecting(false)
    setTool(tool === t ? 'select' : t)
    selectLayer(undefined)
  }
  const tools = (
    <div className="fp-group">
      <Action
        title="选择与检查"
        icon={MousePointer2}
        active={tool === 'select' && !wiring && !placement && !library}
        action={() => selectTool('select')}
      />
      {editingLayers && (
        <Action
          title="框选图层"
          icon={BoxSelect}
          shortcut="M"
          active={tool === 'marquee'}
          action={() => selectTool('marquee')}
        />
      )}
      <Action
        title="拖动画布"
        shortcut="空格 + 拖动"
        icon={Hand}
        active={space || tool === 'pan'}
        action={() => selectTool('pan')}
      />
      {overview && !compact && wireButton}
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
        (space ? 'pan' : tool) +
        (screen.active ? ' fp-window' : '') +
        (presenting ? ' fp-present' : '') +
        (wiring ? ' fp-wiring' : '')
      }
    >
      {recovered && (
        <Modal title="保留未写入的文字" close={() => recover(undefined)}>
          <div className="stack">
            <p>画板已变化或无法保存。请复制这段文字后再关闭。</p>
            <textarea aria-label="未写入的文字" value={recovered} readOnly rows={5} />
            <CopyButton value={recovered} label="复制文字" />
          </div>
        </Modal>
      )}
      {edit && wide && (
        <DesignNav
          design={design}
          page={page}
          selected={selected}
          run={runPage}
          controls={controls}
          choose={reveal}
          create={newPage}
        />
      )}
      <div className="fp-work" data-short={shortStage(viewport) || undefined} ref={workspace}>
        {presenting && !screen.tools && (
          <button
            type="button"
            aria-label="显示演示工具"
            className="fp-reveal"
            data-transient={hint !== undefined || undefined}
            style={hint === undefined ? undefined : { left: hint + '%' }}
            onClick={() => screen.setTools(true)}
          >
            <Ellipsis size={18} aria-hidden="true" />
          </button>
        )}
        {!overview && (!presenting || screen.tools) && (
          <div className="fp-head">
            <Action
              title={backToEdit ? '返回编辑' : play ? '退出演示' : '退出编辑'}
              icon={ChevronLeft}
              action={leaveMode}
            >
              <span>{backToEdit ? '返回编辑' : play ? '退出演示' : '完成'}</span>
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
            {edit && !wide && !compact && (
              <Action title="新建页面" disabled={design.pages.length >= 50} icon={Plus} action={newPage} />
            )}
            <i />
            {edit && !compact && wireButton}
            {edit ? (
              <>
                <Action title="撤销" icon={Undo2} disabled={!edits?.canUndo} action={() => undo()} />
                {!compact && (
                  <Action title="重做" icon={Redo2} disabled={!edits?.canRedo} action={() => undo(true)} />
                )}
                <Action title="演示原型" icon={Play} action={() => switchMode('play')} />
                <Action
                  title="设计属性"
                  icon={PanelRight}
                  active={inspector}
                  action={() => setInspector(!inspector)}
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
                {!compact && <Action title="从头演示" icon={RotateCcw} action={restart} />}
                {program.controls}
                <Action title="显示可点击区域" icon={Eye} active={links} action={() => setLinks(!links)} />
                {canEdit && !compact && (
                  <Action title="编辑画板" icon={Pencil} action={() => switchMode('edit')} />
                )}
              </>
            )}
            {compact ? (
              <ToolbarMenu
                key={mode}
                above={presenting}
                title={edit ? '更多设计操作' : '更多演示操作'}
                items={[
                  ...(edit
                    ? [
                        {
                          label: '新建页面',
                          icon: Plus,
                          disabled: design.pages.length >= 50,
                          action: newPage,
                        },
                        wireItem,
                        moveItem,
                        { label: '重做', icon: Redo2, disabled: !edits?.canRedo, action: () => undo(true) },
                      ]
                    : [
                        { label: '从头演示', icon: RotateCcw, action: restart },
                        canEdit
                          ? { label: '编辑画板', icon: Pencil, action: () => switchMode('edit') }
                          : null,
                      ]),
                  ...(presenting
                    ? [null, { label: '适应屏幕', icon: Proportions, action: fitCanvas }]
                    : fullMenu
                      ? [null, ...zoomItems]
                      : []),
                  null,
                  retryItem,
                  presenting && screen.focus
                    ? {
                        label: '怎样隐藏地址栏',
                        icon: Info,
                        action: () => {
                          screen.setTools(false)
                          notify('浏览器限制了全屏。可将站点添加到主屏幕，作为网页 App 打开。')
                        },
                      }
                    : null,
                  fullscreenItem,
                ]}
              />
            ) : (
              <>
                {retryItem && (
                  <Action title={retryItem.label} icon={retryItem.icon} action={retryItem.action} />
                )}
                {fullscreen}
              </>
            )}
            {presenting && (
              <Action title="收起演示工具" icon={ChevronDown} action={() => screen.setTools(false)} />
            )}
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
            ) : selected?.locked ? (
              <b>图层已锁定，请先解锁</b>
            ) : selected?.effect?.bind ? (
              <b>输入框已绑定变量，请选择其他图层</b>
            ) : selected ? (
              <>
                <select
                  className="fp-wire-source"
                  aria-label="起点图层"
                  title="选择要编辑的跳转"
                  value={selected.id}
                  onChange={(e) => selectLayer(e.target.value)}
                >
                  {page.elements
                    .filter((l) => l === selected || (l.link && !l.locked && !l.hidden && !l.effect?.bind))
                    .map((l) => (
                      <option key={l.id} value={l.id}>
                        {sourceLabel(l)}
                        {l.link && selected !== l
                          ? ' → ' + (pages.find((p) => p.id === l.link)?.name ?? '')
                          : ''}
                      </option>
                    ))}
                </select>
                <span>{selected.behavior?.kind === 'submit' ? '提交后跳转至' : '跳转至'}</span>
                <select
                  aria-label="连线目标画板"
                  title="跳转到哪个画板"
                  value={selected.link ?? ''}
                  onChange={(e) => connect(e.target.value || undefined)}
                >
                  <option value="">拖动闪电或选择画板</option>
                  {pages.map(
                    (p, i) =>
                      (p.id !== page.id || selected.link === p.id) && (
                        <option key={p.id} value={p.id}>
                          {i + 1}. {p.name}
                        </option>
                      ),
                  )}
                </select>
                {selected.link && (
                  <>
                    <MotionControl
                      key={page.id + '/' + selected.id}
                      model={selected}
                      changeLayer={changeLayer}
                      compact
                    />
                    <Action title="移除连线" icon={Unlink} action={() => connect()} />
                  </>
                )}
              </>
            ) : page.elements.some((l) => l.link && !l.hidden && !l.locked && !l.effect?.bind) ? (
              <select
                value=""
                aria-label="选择已有跳转"
                onChange={(e) => selectLayer(e.target.value || undefined)}
              >
                <option value="">选已有跳转或点图层</option>
                {page.elements
                  .filter((l) => l.link && !l.hidden && !l.locked && !l.effect?.bind)
                  .map((l) => (
                    <option key={l.id} value={l.id}>
                      {sourceLabel(l)} → {pages.find((p) => p.id === l.link)?.name}
                    </option>
                  ))}
              </select>
            ) : (
              <b>选择图层，再拖到目标画板</b>
            )}
            {!compact && (
              <>
                <i />
                <Action title="撤销" icon={Undo2} disabled={!edits?.canUndo} action={() => undo()} />
                <Action title="重做" icon={Redo2} disabled={!edits?.canRedo} action={() => undo(true)} />
              </>
            )}
            <Action title="关闭连线" icon={X} action={wires} />
          </div>
        )}
        <div
          ref={stage}
          className="fp-stage"
          tabIndex={play ? undefined : 0}
          aria-label={play ? undefined : '画布'}
          onContextMenu={(e) => {
            const node = e.target as HTMLElement
            if (play || node.closest('input,textarea,select,button,[contenteditable=true]')) return
            e.preventDefault()
            openMenu(e.clientX, e.clientY, node)
          }}
          onKeyDown={(e) => {
            if (play || !(e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey))) return
            e.preventDefault()
            const active = e.currentTarget.querySelector<HTMLElement>('.fp-frame[data-active] .fp-sheet')
            if (!active) return
            const node =
              (items.length > 0 &&
                active.querySelector<HTMLElement>('[data-layer="' + CSS.escape(items[0].id) + '"]')) ||
              active
            const box = node.getBoundingClientRect()
            openMenu(box.left + box.width / 2, box.top + box.height / 2, node)
          }}
          onDoubleClick={(e) => {
            if (!editingLayers || placement || inline || tool !== 'select') return
            const id = (e.target as HTMLElement).closest<HTMLElement>('[data-layer]')?.dataset.layer
            const layer = page.elements.find((l) => l.id === id)
            if (layer) editText(layer)
          }}
          onPointerDownCapture={touch.down}
          onClickCapture={touch.click}
          onPointerMoveCapture={touch.move}
          onPointerUpCapture={touch.end}
          onPointerCancelCapture={touch.end}
          onLostPointerCaptureCapture={touch.lost}
          onPointerDown={(e) => {
            if (space || !gesture.start(e)) startPan(e)
          }}
          onPointerUp={(e) => {
            gesture.move(e, true)
            stopPan(e)
          }}
          onPointerCancel={(e) => {
            gesture.cancel()
            stopPan(e)
          }}
          onPointerMove={(e) => {
            gesture.move(e)
            if (pan.current?.id === e.pointerId)
              e.currentTarget.scrollTo(pan.current.x - e.clientX, pan.current.y - e.clientY)
          }}
          onClick={(e) => {
            if (presenting) {
              // An interaction must never also toggle the presentation controls.
              if (
                !(e.target as Element).closest(
                  '.fp-link,.fp-live,button,input,select,textarea,a,[contenteditable]',
                )
              )
                screen.setTools(!screen.tools)
              return
            }
            if (!editingLayers && !(e.target as HTMLElement).closest('.fp-sheet,button') && tool === 'select')
              selectLayer(undefined)
          }}
        >
          <div
            className={'fp-world' + (multiple ? ' fp-multi-edit' : '')}
            data-fixed={fixed ? '' : undefined}
            style={{ gap, paddingInline: pad, visibility: viewport.w ? 'visible' : 'hidden' }}
          >
            {pages.map((p, i) => (
              <div
                key={p.id}
                className="fp-frame"
                data-wire-page={p.id}
                data-size={p.width + ' × ' + p.height}
                data-active={page === p || undefined}
                data-drop={gesture.drop?.id === p.id ? (targetPreview ? 'ready' : 'blocked') : undefined}
                data-transfer-from={targetPreview?.from.id === p.id || undefined}
                style={{ width: p.width * scale }}
              >
                {(review || multiple) && (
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
                  key={play ? playSession : undefined}
                  page={
                    targetPreview?.to.id === p.id
                      ? targetPreview.to
                      : edit && gesture.preview?.id === p.id
                        ? gesture.preview
                        : p
                  }
                  selection={page === p ? ids : targetPreview?.to.id === p.id ? targetPreview.ids : undefined}
                  marquee={edit && page === p ? gesture.box : undefined}
                  scale={scale}
                  mode={wiring ? 'review' : mode}
                  frameless={presenting}
                  overlay={
                    edit &&
                    canEdit &&
                    (inline && inline.pageId === p.id ? (
                      <InlineText
                        key={inline.model.id}
                        page={page}
                        scale={scale}
                        layer={inline.model}
                        existing={inline.existing}
                        draft={(text) => {
                          textDraft.current = text
                        }}
                        finish={acceptText}
                      />
                    ) : placement ? (
                      <PlacementSurface
                        active={p === page}
                        page={p}
                        scale={scale}
                        selection={placement}
                        add={(layer) => put(layer, p)}
                      />
                    ) : null)
                  }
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
                  <Bridge
                    page={p}
                    next={pages[i + 1]}
                    scale={scale}
                    gap={gap}
                    focus={locatePage}
                    editLink={chooseLink}
                  />
                )}
              </div>
            ))}
            {overview &&
              canEdit &&
              tool === 'select' &&
              pages.length > 1 &&
              selected &&
              !selected.locked &&
              !selected.hidden &&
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
            {!selected && <FlowMenu pages={pages} page={page} focus={locatePage} editLink={chooseLink} />}
            {!selected && props.guideButton}
            {pages.length > 1 && viewport.w >= 900 && (
              <MiniMap pages={pages} page={page} focus={locatePage} />
            )}
          </>
        )}
        {program.panel}
        {menu && !play && (!edit || canEdit) && (
          <Suspense fallback={null}>
            <CanvasMenu
              key={selected?.id ?? 'board'}
              x={menu.x}
              y={menu.y}
              items={actions(menu)}
              close={() => showMenu(undefined)}
            />
          </Suspense>
        )}
        {edit && canEdit && library && workspace.current && (
          <Suspense fallback={null}>
            <IconPalette
              anchor={library}
              scope={workspace.current}
              choose={(icon) => prepare({ type: 'icon', icon })}
              drop={dropIcon}
              close={() => showIcons(undefined)}
            />
          </Suspense>
        )}
        {((message && !inlineFeedback) || tool === 'pin') && (
          <div className="fp-message" role="status">
            {message || '点击画板中的位置添加批注'}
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
        {editingLayers && special && !inspector && (
          <LayerTools compact controls={controls} items={items} close={() => selectLayer()} />
        )}
        <div className="fp-dock" role="toolbar" aria-label="画板工具">
          {overview && tools}
          {overview && compact ? (
            <ToolbarMenu
              above
              title="更多画板操作"
              items={[
                wireItem,
                ...(wiring
                  ? [
                      { label: '撤销', icon: Undo2, disabled: !edits?.canUndo, action: () => undo() },
                      { label: '重做', icon: Redo2, disabled: !edits?.canRedo, action: () => undo(true) },
                    ]
                  : []),
                { label: '聚焦当前画板', icon: RectangleVertical, action: fitPage },
                ...zoomItems,
                null,
                fullscreenItem,
              ]}
            />
          ) : (
            !editingLayers && !fullMenu && zoomControls
          )}
          {overview && (
            <div className="fp-group fp-review-modes">
              <Action title="演示原型" icon={Play} className="fp-start" action={() => switchMode('play')}>
                演示
              </Action>
              {canEdit && (
                <Action title="编辑画板" icon={Pencil} className="fp-primary" action={editBoard}>
                  编辑
                </Action>
              )}
            </div>
          )}
          {editingLayers && (
            <>
              {tools}
              <div className="fp-group fp-palette">
                {layerKinds.slice(0, visibleKinds).map((k) => (
                  <Action
                    title={'添加' + kinds[k]}
                    shortcut={toolKeys[k]}
                    key={k}
                    icon={
                      k === 'icon' && placement?.icon
                        ? icons[placement.icon as keyof typeof icons]
                        : symbols[k]
                    }
                    active={placement?.type === k || (k === 'icon' && !!library)}
                    action={(node) => arm(k, node)}
                  />
                ))}
                {visibleKinds < layerKinds.length && (
                  <ToolbarMenu
                    title="更多图层"
                    above
                    active={
                      placement && layerKinds.indexOf(placement.type) >= visibleKinds
                        ? symbols[placement.type]
                        : library && layerKinds.indexOf('icon') >= visibleKinds
                          ? Smile
                          : undefined
                    }
                    items={layerKinds.slice(visibleKinds).map((k) => ({
                      label: '添加' + kinds[k],
                      shortcut: toolKeys[k],
                      icon: symbols[k],
                      action: () => arm(k),
                    }))}
                  />
                )}
              </div>
              {!compact && zoomControls}
            </>
          )}
        </div>
      </div>
      {edit && inspector && (
        <Suspense fallback={<aside className="fp-inspector" aria-busy="true" />}>
          <Inspector
            extra={
              DesignTools &&
              canEdit &&
              props.designSession && (
                <DesignTools
                  {...props.designSession}
                  page={page}
                  selected={items}
                  reveal={reveal}
                  insert={duplicate}
                  update={(layers) => {
                    if (!canEdit || !edit || !layers.length) return false
                    const changed = new Map(layers.map((l) => [l.id, l]))
                    if (layers.some((l) => !page.elements.some((old) => old.id === l.id && !old.locked)))
                      return false
                    return !!changePage({
                      ...page,
                      elements: page.elements.map((l) => changed.get(l.id) ?? l),
                    })
                  }}
                />
              )
            }
            connectors={program.connectors}
            preview={preview}
            previewChange={previewChange}
            design={design}
            page={page}
            selected={selected}
            controls={controls}
            save={save}
            runPage={runPage}
            close={closeInspector}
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
