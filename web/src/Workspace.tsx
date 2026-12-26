import { CanvasConflict } from './CanvasConflict'
import { useEffect, useId, useLayoutEffect, useRef, useState, lazy } from 'react'
import type { WorkspaceView } from './workspaceRoute'
import {
  Ellipsis,
  PanelLeft,
  MessagesSquare,
  Share,
  Plus,
  Search,
  FileText,
  Layers,
  ChevronDown,
  ChevronRight,
  CloudCheck,
  PackageCheck,
  LockKeyhole,
  Sparkles,
  PencilLine,
  List,
  PanelsTopLeft,
  FolderOpen,
  Keyboard,
  Copy,
  Save,
} from 'lucide-react'
import {
  api,
  ApiError,
  message,
  statuses,
  type Anchor,
  type AppConfig,
  type Thread,
  type Message,
  type Member,
  type Detail,
  type Project,
  type User,
  type Tab,
  type Status,
} from './core'
import { uuid } from './uuid'
import type { Mode } from './protoArtboard'
import type { LayerControls } from './layerActions'
import { PageRow } from './PageRow'
import type { RunPage } from './pageActions'
import { useCanvasEdits } from './useCanvasEdits'
import { LayerList } from './DesignNav'
import { ProjectSpace, DeviceIcon } from './ProjectSpace'
import { primarySample } from './primarySample'
import { Avatar, ConfirmAction, Logo, Modal, Notice } from './ui'
import { AccountMenu, PasswordDialog } from './Account'
import { Access, AccessPreview, sampleMembers } from './Access'
import { DocOutline } from './DocOutline'
import { DocumentView } from './Document'
import { Threads } from './Threads'
import { ReviewInbox } from './Workflow'
import { useLiveDocument } from './LiveDocument'
import { useCanvas } from './useCanvas'
import { equalDesign } from './canvasMerge'
import { Appearance, Thumbnail } from './Appearance'
import { edition } from '@edition'
import { WorkspaceSection } from './WorkspaceSection'
import { guideLabel, guideSummary } from './designGuide'

const DesignGuideDialog = lazy(async () => ({
  default: (await import('./DesignGuideDialog')).DesignGuideDialog,
}))

const Prototype = lazy(async () => ({ default: (await import('./Prototype')).Prototype }))
const Delivery = lazy(async () => ({ default: (await import('./Delivery')).Delivery }))
const Reconcile = lazy(async () => ({ default: (await import('./Delivery')).Reconcile }))
const ReviewModal = lazy(async () => ({ default: (await import('./Delivery')).ReviewModal }))

const tabs: [Tab, string, typeof FileText][] = [
  ['doc', '需求', FileText],
  ['design', '设计', Layers],
  ['delivery', '交付', PackageCheck],
]
const phoneToolbarQuery = '(max-width: 479px)'
const discussionQuery = '(max-width: 1280px)'
const floatingDiscussion = () => matchMedia(discussionQuery).matches

type WorkspaceProps = {
  leaveCheck: { current: (() => boolean) | undefined }
  landing: Tab
  requestedView?: WorkspaceView
  changeView: (view: WorkspaceView) => void
  initial: Detail
  me?: User | null
  config: AppConfig | null
  projects: Project[]
  setProjects: (p: Project[]) => void
  navigate: (nextHash: string) => void
  visit: (id?: string, target?: Tab) => void
  logout: () => void
  openAuth: (item?: Detail, signup?: boolean) => void
  create: () => void
  shared: boolean
  privateError: (e: unknown) => void
}
type Dialog = 'projects' | 'password' | 'share' | 'mcp' | 'save' | 'conflict' | 'guide'
export default function Workspace({
  leaveCheck,
  landing,
  requestedView,
  changeView,
  initial,
  me,
  config,
  projects,
  setProjects,
  navigate,
  visit,
  logout,
  openAuth,
  create,
  shared,
  privateError,
}: WorkspaceProps) {
  const demo = !me && !shared
  const WorkspaceTopBarExtra = edition.slots.workspaceTopBarExtra
  const WorkspaceAccountMenuExtra = edition.slots.workspaceAccountMenuExtra
  const mobileMenuId = useId()
  const shortcutsId = useId()
  const [phoneToolbar, setPhoneToolbar] = useState(() => matchMedia(phoneToolbarQuery).matches)
  const [toolsMenu, setToolsMenu] = useState<HTMLDivElement | null>(null)
  useEffect(() => {
    const query = matchMedia(phoneToolbarQuery)
    const update = () => setPhoneToolbar(query.matches)
    query.addEventListener('change', update)
    return () => query.removeEventListener('change', update)
  }, [])
  const [baseline, base] = useState(initial)
  const [d, modify] = useState(initial)
  const [tab, switchTab] = useState<Tab>(landing)
  const [left, showLeft] = useState(!shared && landing !== 'delivery' && window.innerWidth >= 1180)
  const [right, showRight] = useState(false)
  const [readingView, setReadingView] = useState<HTMLDivElement | null>(null)
  const panels = useRef({ left: window.innerWidth >= 1180, right: false })
  useEffect(() => {
    if (shared || tab === 'delivery') return
    const wide = matchMedia('(min-width:1180px)')
    const narrow = matchMedia(discussionQuery)
    const sidebar = () => showLeft(wide.matches)
    const chat = () => {
      if (narrow.matches) showRight(false)
      if (!wide.matches) showLeft(false)
    }
    wide.addEventListener('change', sidebar)
    narrow.addEventListener('change', chat)
    return () => {
      wide.removeEventListener('change', sidebar)
      narrow.removeEventListener('change', chat)
    }
  }, [shared, tab])
  const [immersive, setImmersive] = useState(false)
  const [modal, show] = useState<Dialog>()
  const [query, findPage] = useState('')
  const [compact, setCompact] = useState(false)
  const [members, setMembers] = useState<Member[]>(demo ? sampleMembers : [])
  const [summary, describe] = useState('')
  const [originalTitle, rename] = useState<string>()
  const titleButton = useRef<HTMLButtonElement>(null)
  const titleInput = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const [error, warn] = useState('')
  const [toast, say] = useState('')
  const primary = demo && initial.id === primarySample.detail.id ? primarySample : undefined
  const [threads, update] = useState<Thread[]>(() => primary?.threads() ?? [])
  const [active, focus] = useState<string>()
  const [anchor, locate] = useState<Anchor>()
  const [anchorVersion, markVersion] = useState(0)
  const [historical, pointTo] = useState<Thread>()
  const currentArchived = !!projects.find((p) => p.id === d.id)?.archived
  const [page, select] = useState<{ id: string; tick: number; layer?: string; mode?: Mode }>()
  const [tree, showTree] = useState(false)
  const [picked, pick] = useState<string[]>([])
  const layerControls = useRef<LayerControls>(null)
  const [selectedPage, setSelectedPage] = useState(d.design.pages[0].id)
  const reviewPage = d.design.pages.find((p) => p.id === selectedPage) ?? d.design.pages[0]
  const browsingLayers = tree && tab === 'design'
  const [quote, setQuote] = useState<{ quote: string; tick: number }>()
  const [remote, setRemote] = useState<Detail>()
  const [old, preview] = useState<Detail>()
  const pendingVersion = useRef('')
  const allowed = ['owner', 'editor'].includes(d.role) && !shared
  const editing = !!me && allowed
  const live = useLiveDocument({
    projectId: d.id,
    userId: me?.id ?? '',
    version: baseline.version,
    active: tab === 'doc',
    enabled: editing,
    onChange: (document) => modify((prev) => (prev.document === document ? prev : { ...prev, document })),
    onError: privateError,
  })
  const canvas = useCanvas({
    layerPatches: config?.canvasLayerPatches,
    enabled: editing,
    base: baseline,
    onChange: (design) => change({ design }),
    onError: privateError,
  })
  const edits = useCanvasEdits(d.design, allowed, canvas.edit, say)
  const unsynced = !!live?.pending || canvas.pending || d.title !== baseline.title
  const dirty = unsynced || d.document !== baseline.document || !equalDesign(d.design, baseline.design)
  const comment = d.role !== 'viewer' && !shared
  const path = '/projects/' + d.id
  const pending = threads.filter((t) => !t.resolved)
  const needle = tab === 'doc' ? '' : query.trim().toLowerCase()
  const matches = d.design.pages
    .map((page, i) => ({ page, i }))
    .filter(({ page }) => page.name.toLowerCase().includes(needle) || page.id.toLowerCase().includes(needle))
  const commentsByPage = new Map<string, number>()
  for (const t of pending) {
    if (t.anchor.pageId && t.version === d.version)
      commentsByPage.set(t.anchor.pageId, (commentsByPage.get(t.anchor.pageId) ?? 0) + 1)
  }
  const visibleLeft = left && !immersive
  const guideButton = !shared && (
    <button
      className="guide-button"
      aria-haspopup="dialog"
      title={guideSummary(d.design.guide)}
      aria-label={guideLabel(d.design.guide) + '，选择开发用的设计稿'}
      onClick={() => show('guide')}
    >
      {guideLabel(d.design.guide)}
      <ChevronDown size={14} />
    </button>
  )
  const visibleRight = right && !immersive
  const activeThumbnail = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    activeThumbnail.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [selectedPage, visibleLeft, tab, needle, compact, browsingLayers, d.version])
  const pollID = useRef(0)
  const state = useRef({ dirty, baseline, immersive, d, live })
  state.current = { dirty, baseline, immersive, d, live }
  const afterMerge = useRef<Detail | undefined>(undefined)
  useEffect(() => {
    const accepted = afterMerge.current
    if (accepted && accepted.version === baseline.version && live?.ready) {
      afterMerge.current = undefined
      if (!equalDesign(accepted.design, baseline.design)) canvas.edit(accepted.design)
      if (accepted.document !== baseline.document) live.replace(accepted.document)
    }
  }, [baseline.version, live?.ready])
  const modalClose = () => {
    if (!busy) {
      show(undefined)
      warn('')
    }
  }
  function requireAccount(action: Dialog) {
    warn('')
    show(action)
  }
  function change(patch: Partial<Detail>) {
    modify((prev) => ({ ...prev, ...patch }))
  }
  function openSave() {
    // The save shortcut can run before an inline rename loses focus.
    const title = titleInput.current?.value.trim() || d.title
    titleInput.current?.blur()
    if ((!dirty && title === d.title) || !allowed || canvas.conflict) return
    if (remote) {
      show('conflict')
      return
    }
    if (demo) openAuth({ ...d, title }, true)
    else requireAccount('save')
  }
  // Keep navigation inside this mounted workspace. Browser history can change
  // the view without throwing away editor state or reconnecting collaboration.
  const currentView = useRef<WorkspaceView | undefined>(undefined)
  function recordView(view: WorkspaceView) {
    currentView.current = view
    changeView(view)
  }
  useLayoutEffect(() => {
    if (!requestedView || currentView.current === requestedView) return
    currentView.current = requestedView
    if (tab !== landing) go(landing, requestedView)
    if (requestedView === 'edit') {
      if (allowed) select({ id: reviewPage.id, tick: Date.now(), mode: 'edit' })
      else recordView('design')
    } else if (requestedView === 'design' && immersive) {
      select({ id: reviewPage.id, tick: Date.now(), mode: 'review' })
    }
  }, [requestedView])

  function go(next: Tab, view: WorkspaceView = next) {
    if (next !== tab) recordView(view)
    switchTab(next)
    if (next !== tab) {
      setImmersive(false)
      // Switching tabs remounts the canvas. Restore the last viewed board,
      // including navigation via a link or the pager, not an old sidebar click.
      if (next === 'design') {
        select({ id: reviewPage.id, tick: Date.now() })
        if (active !== 'pending' && !pins.some((p) => p.id === active && p.pageId === reviewPage.id))
          focus(undefined)
      }
      if (!shared && next === 'delivery') {
        panels.current = { left, right }
        showLeft(false)
        showRight(false)
      } else if (!shared && tab === 'delivery') {
        showLeft(window.innerWidth >= 1180 && panels.current.left)
        showRight(!floatingDiscussion() && (panels.current.right || right))
      }
    }
    if (window.innerWidth < 1180) showLeft(false)
  }
  function openPage(id: string, threadId?: string) {
    go('design')
    focus(threadId)
    select({ id, tick: Date.now() })
  }
  const runPage: RunPage = (id, action) => {
    if (action === 'open') return openPage(id)
    if (action === 'play' || action === 'edit') {
      if (action === 'edit' && !allowed) return
      go('design', action === 'edit' ? 'edit' : 'design')
      focus(undefined)
      select({ id, tick: Date.now(), mode: action })
      return
    }
    const next = edits.page(id, action)
    if (!next) return
    if (action === 'insert' || action === 'duplicate') findPage('')
    if (typeof action === 'object' || (action === 'delete' && id !== reviewPage.id)) return
    if (tab === 'design') openPage(next)
    else setSelectedPage(next)
  }
  function discussion() {
    if (window.innerWidth < 1180) showLeft(false)
    showRight(true)
  }
  function mark(a: Anchor) {
    if (dirty && !demo) {
      say('请先保存版本，再标注这一版的内容。')
      openSave()
      return
    }
    select(undefined)
    focus(a.type === 'page' ? 'pending' : undefined)
    markVersion(d.version)
    locate(a)
    discussion()
  }
  function choose(t?: Thread) {
    focus(t?.id)
    if (!t) return
    if (t.anchor.type === 'page' && t.anchor.pageId) openPage(t.anchor.pageId, t.id)
    if (floatingDiscussion() && t.anchor.type !== 'project') showRight(false)
    if (t.anchor.type === 'document') {
      go('doc')
      setQuote({ quote: t.anchor.quote ?? '', tick: Date.now() })
    }
  }
  function replace(next: Detail) {
    pollID.current++
    base(next)
    modify(next)
    setRemote(undefined)
    pendingVersion.current = ''
    setProjects([{ ...next, archived: currentArchived }, ...projects.filter((p) => p.id !== next.id)])
  }
  function pendingEdits() {
    return (demo ? dirty : unsynced) || !!document.querySelector('.fp-inline-text')
  }
  function leave() {
    return !pendingEdits() || confirm('本页仍有未同步的修改。确定离开？')
  }
  async function reloadThreads() {
    const items = await api<Thread[]>(path + '/threads')
    pollID.current++
    update(items)
  }
  async function save() {
    if (busy) return
    setBusy(true)
    warn('')
    try {
      await live?.flush()
      const current = await canvas.flush()
      if (live?.text !== d.document || !equalDesign(current.design, d.design))
        throw new ApiError('其他成员更新了草稿，请先核对最新内容再保存。', 409)
      const reuse = config?.canvasReferences === true
      const next = await api<Omit<Detail, 'design'> & { design: Detail['design'] | null }>(
        path,
        {
          title: d.title,
          document: d.document,
          ...(reuse ? { useSyncedCanvas: true } : { design: d.design }),
          summary,
          baseVersion: d.version,
          liveRevision: live?.revision,
          canvasRevision: current.revision,
        },
        'PUT',
      )
      replace({ ...next, design: next.design ?? current.design })
      show(undefined)
      describe('')
      say('已保存 v' + next.version)
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) {
        try {
          const fresh = await api<Detail>(path)
          if (fresh.version === d.version) {
            canvas.wake()
            warn(message(e))
            return
          }
          setRemote(fresh)
          show('conflict')
        } catch (err) {
          warn(message(err))
        }
      } else if (!(e instanceof ApiError && e.status === 401)) warn(message(e))
    } finally {
      setBusy(false)
    }
  }
  async function transition(status: Status) {
    if (demo) {
      openAuth(d, true)
      return
    }
    replace(await api<Detail>(path + '/status', { baseVersion: d.version, status }))
    say(status === 'approved' ? '已确认交付 v' + d.version : '已更新为' + statuses[status])
  }
  async function send({
    anchor: a,
    thread,
    body,
    resolved,
  }: {
    anchor?: Anchor
    thread?: string
    body?: string
    resolved?: boolean
  }) {
    if (demo) {
      const createdAt = new Date().toISOString()
      const m: Message = { author: '访客', createdAt, body: body ?? '', ai: false }
      update((old) =>
        thread
          ? old.map((t) =>
              t.id !== thread
                ? t
                : resolved === undefined
                  ? { ...t, messages: [...t.messages, m] }
                  : { ...t, resolved },
            )
          : [...old, { id: uuid(), anchor: a!, messages: [m], createdAt, version: 1, resolved: false }],
      )
    } else {
      if (!thread && anchor && (anchorVersion !== d.version || dirty))
        throw new ApiError('内容已更新，请取消原定位并在最新保存的版本上重新选择。', 409)
      const suffix = thread ? '/' + thread + (resolved === undefined ? '/reply' : '/resolve') : ''
      await api(
        path + '/threads' + suffix,
        thread
          ? resolved === undefined
            ? { body }
            : { resolved }
          : { anchor: a, baseVersion: d.version, body },
      )
      await reloadThreads()
    }
  }
  useEffect(() => {
    if (!toast) return
    const id = setTimeout(() => say(''), 3200)
    return () => clearTimeout(id)
  }, [toast])
  useEffect(() => {
    if (shared || demo) return
    let live = true
    let cursor: string | undefined
    let peopleCursor: string | undefined
    const poll = async () => {
      const tick = ++pollID.current
      try {
        const list = await api<Project[]>('/projects')
        if (!live || tick !== pollID.current) return
        setProjects(list)
        const current = list.find((p) => p.id === d.id)
        if (!current) throw new ApiError('项目不存在或已无权访问', 404)
        // The optional member strip must never delay role changes or block threads.
        if (!peopleCursor || peopleCursor !== current.cursor) {
          void api<Member[]>(path + '/members')
            .then((people) => {
              if (!live || tick !== pollID.current) return
              setMembers(people)
              peopleCursor = current.cursor
            })
            .catch(() => {
              if (live && tick === pollID.current) setMembers([])
            })
        }
        if (!cursor || current.cursor !== cursor) {
          void api<Thread[]>(path + '/threads')
            .then((items) => {
              if (!live || tick !== pollID.current) return
              update(items)
              cursor = current.cursor
            })
            .catch((e) => {
              if (!live || tick !== pollID.current) return
              privateError(e)
              say('讨论同步中断，稍后自动重试')
            })
        }
        const prev = state.current.baseline
        if (
          current &&
          (current.version !== prev.version || current.status !== prev.status || current.role !== prev.role)
        ) {
          if (
            pendingVersion.current === current.version + ':' + current.status &&
            current.role === prev.role &&
            (state.current.dirty || state.current.immersive)
          )
            return
          const incoming = await api<Detail>(path)
          if (!live || tick !== pollID.current) return
          const local = state.current.d
          const checkedOut =
            (incoming.title === local.title || prev.title === local.title) &&
            (equalDesign(incoming.design, local.design) || equalDesign(prev.design, local.design)) &&
            (incoming.document === local.document || prev.document === local.document)
          if (!['owner', 'editor'].includes(incoming.role) && ['owner', 'editor'].includes(prev.role)) {
            show(undefined)
            modify(incoming)
            base(incoming)
            setRemote(undefined)
            say('编辑权限已变更，已切换至保存的版本')
          } else if (
            (state.current.dirty && !checkedOut) ||
            (state.current.immersive && !equalDesign(incoming.design, local.design))
          ) {
            if (incoming.role !== prev.role) {
              modify((p) => ({ ...p, role: incoming.role }))
              base((p) => ({ ...p, role: incoming.role }))
            }
            pendingVersion.current = incoming.version + ':' + incoming.status
            setRemote(incoming)
          } else {
            modify(incoming)
            base(incoming)
            setRemote(undefined)
            say('已同步项目最新状态')
          }
        }
      } catch (e) {
        if (live && tick === pollID.current) {
          privateError(e)
          say('同步中断，稍后自动重试')
        }
      }
    }
    const events = new EventSource('/api' + path + '/stream')
    events.onmessage = ({ data }) => {
      if (data === 'live' || data === 'draft') state.current.live?.refresh()
      if (data !== 'canvas' && data !== 'live' && data !== 'draft') {
        void poll()
        window.dispatchEvent(new Event('forma:reviews'))
        state.current.live?.refresh()
      }
      if (data === 'all' || data === 'canvas' || data === 'draft')
        window.dispatchEvent(new Event('forma:canvas'))
    }
    window.addEventListener('forma:project', poll)
    poll()
    const handle = setInterval(poll, 12000)
    document.addEventListener('visibilitychange', poll)
    return () => {
      live = false
      events.close()
      window.removeEventListener('forma:project', poll)
      clearInterval(handle)
      document.removeEventListener('visibilitychange', poll)
    }
  }, [path])
  useEffect(() => {
    const before = (event: BeforeUnloadEvent) => {
      if (pendingEdits()) {
        event.preventDefault()
        event.returnValue = true
      }
    }
    const key = (event: KeyboardEvent) => {
      if (
        event.defaultPrevented ||
        (event.key === 'Escape' &&
          'popover' in HTMLElement.prototype &&
          document.querySelector('[popover]:popover-open'))
      )
        return
      if ((event.metaKey || event.ctrlKey) && event.key === 's') {
        event.preventDefault()
        if (!modal && !document.querySelector('dialog[open]')) openSave()
      }
      if (event.key === 'Escape' && !modal && !document.querySelector('dialog[open]')) {
        if (window.innerWidth < 1180) showLeft(false)
        if (floatingDiscussion()) showRight(false)
      }
    }
    leaveCheck.current = leave
    window.addEventListener('keydown', key)
    window.addEventListener('beforeunload', before)
    return () => {
      leaveCheck.current = undefined
      window.removeEventListener('keydown', key)
      window.removeEventListener('beforeunload', before)
    }
  })
  const pins = threads.flatMap((t, i) =>
    t.version !== d.version || (!demo && dirty) || t.anchor.type !== 'page' || (t.resolved && t.id !== active)
      ? []
      : [{ id: t.id, pageId: t.anchor.pageId!, x: t.anchor.x!, y: t.anchor.y!, number: i + 1 }],
  )
  if (anchor?.type === 'page' && anchorVersion === d.version && (!dirty || demo))
    pins.push({
      id: 'pending',
      pageId: anchor.pageId!,
      x: anchor.x!,
      y: anchor.y!,
      number: threads.length + 1,
    })
  const connectAI = () => requireAccount('mcp')
  const shareProject = () => requireAccount('share')
  const toggleLeft = () => {
    showLeft(!left)
    if (floatingDiscussion()) showRight(false)
  }
  return (
    <div className="app">
      <header className="topbar">
        <div className="bar-identity">
          <div className="brand-area">
            <button
              className="bare"
              onClick={() => {
                if (shared || leave()) visit()
              }}
              title="返回我的项目"
              aria-label="返回我的项目"
            >
              <Logo />
            </button>
            {!immersive && !shared && (
              <button
                className="icon side-toggle"
                aria-expanded={visibleLeft}
                title="项目侧边栏"
                onClick={toggleLeft}
              >
                <PanelLeft />
              </button>
            )}
          </div>
          <div className="project-heading">
            {allowed && originalTitle !== undefined ? (
              <input
                ref={titleInput}
                className="title-input"
                aria-label="项目名称"
                autoFocus
                maxLength={100}
                defaultValue={originalTitle}
                onFocus={(e) => e.currentTarget.select()}
                onBlur={(e) => {
                  const title = e.currentTarget.value.trim()
                  if (title && title !== originalTitle) change({ title })
                  rename(undefined)
                }}
                onKeyDown={(e) => {
                  if (e.nativeEvent.isComposing || (e.key !== 'Enter' && e.key !== 'Escape')) return
                  e.preventDefault()
                  e.stopPropagation()
                  if (e.key === 'Escape') e.currentTarget.value = originalTitle
                  e.currentTarget.blur()
                  requestAnimationFrame(() => titleButton.current?.focus({ preventScroll: true }))
                }}
              />
            ) : (
              <button
                ref={titleButton}
                className="title-btn"
                disabled={!allowed}
                title={allowed ? '编辑项目名称 · ' + d.title : d.title}
                onClick={() => rename(d.title)}
              >
                <span className="truncate">{d.title}</span>
                {allowed && <PencilLine size={14} />}
              </button>
            )}
            {(dirty || d.status !== 'draft') && (
              <button
                className={'badge ' + (dirty ? 'pending' : d.status)}
                title="交付状态"
                onClick={() => go('delivery')}
              >
                {dirty ? (demo ? '未保存' : unsynced ? '编辑中' : '协作草稿') : statuses[d.status]}
              </button>
            )}
          </div>
        </div>
        <nav className="seg top-tabs" aria-label="项目视图">
          {tabs.map(([key, label, Icon]) => (
            <button
              key={key}
              type="button"
              aria-current={key === tab ? 'page' : undefined}
              title={key === 'doc' ? '需求文档' : key === 'design' ? '设计画板' : '评审与交付'}
              className={key === tab ? 'on' : ''}
              onClick={() => go(key)}
            >
              <Icon />
              {label}
            </button>
          ))}
        </nav>
        <div className="tools">
          {shared ? (
            <span className="badge">
              <LockKeyhole />
              只读 v{d.version}
            </span>
          ) : (
            <>
              {dirty ? (
                <button
                  className="save-btn"
                  aria-label="保存版本"
                  onClick={openSave}
                  disabled={!allowed}
                  title="保存版本 (⌘S)"
                >
                  <Save />
                </button>
              ) : (
                <button
                  className="version"
                  onClick={() => go('delivery')}
                  title={demo ? '示例项目' : '已保存'}
                >
                  {demo ? '示例' : <CloudCheck />} v{d.version}
                </button>
              )}
              {phoneToolbar ? (
                <>
                  <button
                    type="button"
                    className="icon project-menu-toggle"
                    popoverTarget={mobileMenuId}
                    title="项目工具"
                    aria-label="项目工具"
                  >
                    <Ellipsis />
                  </button>
                  <div
                    popover="auto"
                    id={mobileMenuId}
                    className="mobile-project-menu"
                    role="group"
                    aria-label="项目工具"
                    onClick={(e) => {
                      if ((e.target as Element).closest('button:enabled')) e.currentTarget.hidePopover()
                    }}
                  >
                    <button type="button" onClick={shareProject}>
                      <Share />
                      分享项目
                    </button>
                    <button type="button" onClick={connectAI}>
                      <Sparkles />
                      连接 AI
                    </button>
                    <div ref={setToolsMenu} />
                  </div>
                </>
              ) : (
                <button className="ai-button" aria-label="连接 AI" title="连接 AI 客户端" onClick={connectAI}>
                  <Sparkles />
                  <span>连接 AI</span>
                </button>
              )}
              {!immersive && !!members.length && (
                <button
                  className="people"
                  aria-label={'项目成员，' + members.length + ' 人'}
                  title={
                    '项目成员 · ' +
                    members
                      .slice(0, 6)
                      .map((m) => m.name)
                      .join('、') +
                    (members.length > 6 ? ' 等' : '')
                  }
                  onClick={() => requireAccount('share')}
                >
                  {members.slice(0, 3).map((m) => (
                    <Avatar key={m.id} name={m.name} illustrated={demo} />
                  ))}
                  {members.length > 3 && <span>+{members.length - 3}</span>}
                </button>
              )}
              {WorkspaceTopBarExtra && (
                <WorkspaceTopBarExtra
                  toolsMenu={toolsMenu}
                  savedDetail={baseline}
                  detail={d}
                  me={me ?? null}
                  shared={shared}
                  demo={demo}
                  config={config}
                  navigate={navigate}
                />
              )}
              {!phoneToolbar && (
                <button
                  className="icon share-btn"
                  aria-label="分享项目"
                  title="分享项目"
                  onClick={shareProject}
                >
                  <Share />
                </button>
              )}
              {!immersive && (
                <button
                  title="项目讨论"
                  aria-expanded={visibleRight}
                  className={'icon talk' + (right ? ' selected' : '')}
                  onClick={() => (right ? showRight(false) : discussion())}
                >
                  <MessagesSquare />
                  {pending.length > 0 && <i />}
                </button>
              )}
            </>
          )}
        </div>
      </header>
      {canvas.issue && !remote && (
        <div className="banner" role="status">
          {canvas.issue}
          <button onClick={canvas.wake}>重试同步</button>
        </div>
      )}
      {canvas.conflict && (
        <CanvasConflict design={d.design} value={canvas.conflict} resolve={canvas.resolve} />
      )}
      {remote && (
        <div className="banner">
          其他成员更新了项目，你的本地修改仍保留。<button onClick={() => show('conflict')}>检查差异</button>
        </div>
      )}
      <main className="workspace">
        {(visibleLeft || visibleRight) && (
          <button
            aria-label="关闭侧栏"
            className={'scrim' + (visibleLeft ? ' has-left' : '')}
            onClick={() => {
              if (window.innerWidth < 1180) showLeft(false)
              if (floatingDiscussion()) showRight(false)
            }}
          />
        )}
        {visibleLeft && (
          <aside className={'sidebar panel' + (tab === 'doc' ? ' reading-side' : '')}>
            <div className="row sidebar-actions">
              <button
                className="browse-projects"
                aria-haspopup="dialog"
                onClick={() => {
                  show('projects')
                }}
              >
                <FolderOpen />
                项目空间
                <ChevronDown />
              </button>
              <button
                className="icon"
                title="新建项目"
                onClick={() => {
                  if (leave()) create()
                }}
              >
                <Plus />
              </button>
            </div>
            {!demo && (
              <ReviewInbox
                hideEmpty
                open={(id) => {
                  if (id === d.id) go('delivery')
                  else if (leave()) visit(id, 'delivery')
                }}
              />
            )}
            {tab === 'doc' && readingView && (
              <DocOutline
                view={readingView}
                onSelect={() => {
                  if (window.innerWidth < 1180) showLeft(false)
                }}
              />
            )}
            {tab === 'design' && guideButton}
            <div className="row side-head">
              <h3>
                设计画板 <small>{d.design.pages.length}</small>
              </h3>
              {tab === 'design' && (
                <button
                  className="icon tree-switch"
                  title="查看图层"
                  aria-pressed={tree}
                  onClick={() => showTree(!tree)}
                >
                  <Layers />
                </button>
              )}
              <button
                className="icon"
                title={compact ? '显示缩略图' : '切换紧凑列表'}
                onClick={() => setCompact(!compact)}
              >
                {compact ? <PanelsTopLeft /> : <List />}
              </button>
            </div>
            <label className="find-pages">
              <Search size={15} />
              <input
                type="search"
                aria-label="搜索页面"
                placeholder="搜索页面"
                value={query}
                onChange={(e) => findPage(e.target.value)}
              />
            </label>
            <div className={'page-list' + (compact ? ' compact' : '') + (browsingLayers ? ' with-tree' : '')}>
              {!matches.length && <small className="no-pages">没有匹配的页面</small>}
              {matches.map(({ page: p, i }) => {
                const count = commentsByPage.get(p.id) ?? 0
                const selected = tab === 'design' && selectedPage === p.id
                return (
                  <PageRow
                    page={p}
                    index={i}
                    count={d.design.pages.length}
                    editable={allowed}
                    run={runPage}
                    className={'page-entry' + (selected ? ' chosen' : '')}
                    key={p.id}
                    ref={selected ? activeThumbnail : undefined}
                    aria-current={selected ? 'page' : undefined}
                    data-wire-page={p.id}
                    title={p.name + ' · ' + p.width + ' × ' + p.height}
                    onClick={() => openPage(p.id)}
                  >
                    {compact ? <DeviceIcon kind={p.device} /> : <Thumbnail page={p} />}
                    <span className="page-info">
                      {!compact && <small className="page-code">P-{String(i + 1).padStart(2, '0')}</small>}
                      <span className="truncate">{p.name}</span>
                      {!compact && count > 0 && <small className="has-pending">{count} 条待处理</small>}
                    </span>
                    {compact && <small className="page-number">{String(i + 1).padStart(2, '0')}</small>}
                  </PageRow>
                )
              })}
            </div>
            {browsingLayers ? (
              <LayerList
                key={reviewPage.id}
                page={reviewPage}
                selected={reviewPage.elements.find((l) => l.id === picked.at(-1))}
                controls={
                  allowed
                    ? {
                        ids: picked,
                        select: (...args) => layerControls.current?.select(...args),
                        run: (...args) => layerControls.current?.run(...args),
                      }
                    : undefined
                }
                choose={(layer) => {
                  focus(undefined)
                  select({ id: reviewPage.id, tick: Date.now(), layer: layer.id })
                  if (window.innerWidth < 1180) showLeft(false)
                }}
              />
            ) : (
              <>
                <div className="links">
                  <button popoverTarget={shortcutsId}>
                    <Keyboard />
                    快捷键
                  </button>
                  <div
                    id={shortcutsId}
                    className="key-list"
                    popover="auto"
                    role="region"
                    aria-label="快捷键"
                    tabIndex={0}
                  >
                    {[
                      ['保存版本', '⌘ S'],
                      ['发送讨论', '⌘ Enter'],
                      ['选择工具 / 框选', 'V / M'],
                      ['平移画布', '空格 + 拖动 / 中键拖动'],
                      ['移到其他画板', '拖到目标画板 / 右键菜单'],
                      ['多选 / 单独选中组内图层', 'Shift / Alt + 单击'],
                      ['全选图层', '⌘ A'],
                      ['组合 / 取消组合', '⌘ G / ⌘ Shift G'],
                      ['列表重命名', 'F2'],
                      ['文本、矩形、图片、图标', 'T / R / I / O'],
                      ['按钮、输入框、热区', 'B / U / H'],
                      ['取消工具或退出当前模式', 'Esc'],
                      ['画板快捷菜单', 'Shift F10'],
                      ['设计时撤销', '⌘ Z'],
                      ['设计时重做', '⌘ Shift Z'],
                      ['创建副本', '⌘ D'],
                      ['复制、粘贴图层', '⌘ C / ⌘ V'],
                      ['移动图层 1 像素', '方向键'],
                      ['移动图层 10 像素', 'Shift 方向键'],
                      ['删除图层', 'Delete'],
                    ].map(([label, key]) => (
                      <div className="row" key={label}>
                        {label}
                        <kbd>{key}</kbd>
                      </div>
                    ))}
                    <small>Windows 和 Linux 请用 Ctrl 代替 ⌘。</small>
                  </div>
                </div>
                {demo ? (
                  <div className="demo-invite">
                    <img src="/review.svg" alt="" />
                    <b>正在体验示例</b>
                    <p>改动仅在本页保留。保存副本，邀请团队一起协作。</p>
                    <button className="soft" onClick={() => openAuth(d, true)}>
                      <Copy />
                      保存副本
                    </button>
                  </div>
                ) : (
                  <div className="grow" />
                )}
              </>
            )}
            <div className="account-row">
              {me ? (
                <AccountMenu
                  sidebar
                  name={me.name}
                  password={() => show('password')}
                  logout={() => {
                    if (leave()) logout()
                  }}
                >
                  {WorkspaceAccountMenuExtra && (
                    <WorkspaceAccountMenuExtra config={config} navigate={navigate} />
                  )}
                </AccountMenu>
              ) : (
                <button className="account" onClick={() => openAuth()}>
                  <Avatar name="访客" illustrated={demo} />
                  <span className="truncate">登录或注册</span>
                  <ChevronRight />
                </button>
              )}
              <Appearance />
            </div>
          </aside>
        )}
        <div className="center">
          {tab === 'design' ? (
            <WorkspaceSection key="design">
              <Prototype
                guideButton={guideButton}
                projectId={editing && !demo ? d.id : undefined}
                design={d.design}
                edits={edits}
                canEdit={allowed}
                designSession={
                  allowed && edition.slots.designTools
                    ? {
                        projectId: demo ? undefined : d.id,
                        version: d.version,
                        dirty,
                        config,
                        connect: () => requireAccount('mcp'),
                        saveVersion: !canvas.conflict && !busy ? openSave : undefined,
                      }
                    : undefined
                }
                canComment={comment}
                pins={pins}
                activePin={active}
                onPin={(id) => {
                  if (id === 'pending') {
                    select(undefined)
                    focus(id)
                  } else choose(threads.find((t) => t.id === id))
                  discussion()
                }}
                onAddPin={(point) => mark({ type: 'page', ...point })}
                onImmersive={(active, mode) => {
                  setImmersive(active)
                  if (mode !== 'play') recordView(mode === 'edit' ? 'edit' : 'design')
                }}
                focusPage={page}
                onPage={setSelectedPage}
                layerControls={layerControls}
                onLayer={pick}
              />
            </WorkspaceSection>
          ) : tab === 'doc' ? (
            <DocumentView
              onPreview={setReadingView}
              live={live}
              d={d}
              edit={allowed}
              comment={comment}
              change={(document) => change({ document })}
              annotate={mark}
              focus={quote}
              openPage={openPage}
            />
          ) : (
            <WorkspaceSection key="delivery">
              <Delivery
                onGuide={() => show('guide')}
                preview={
                  primary?.reviews?.length && threads.length > 0
                    ? {
                        reviews: primary.reviews,
                        threads,
                        inspect: (thread) => {
                          choose(thread)
                          discussion()
                        },
                      }
                    : undefined
                }
                d={d}
                demo={demo}
                shared={shared}
                dirty={dirty}
                open={pending.length}
                canEdit={allowed}
                discuss={discussion}
                save={!canvas.conflict && !busy ? openSave : undefined}
                transition={transition}
                restore={(v) => {
                  if (editing && !live?.ready) {
                    say('请等待文档同步完成后再恢复。')
                    return
                  }
                  canvas.edit(v.design)
                  live?.replace(v.document)
                  change({ title: v.title, document: v.document })
                  describe('恢复自 v' + v.version)
                  show('save')
                }}
              />
            </WorkspaceSection>
          )}
        </div>
        {!shared && (
          <div className={'threads-wrap' + (visibleRight ? '' : ' closed')}>
            <Threads
              demo={demo}
              d={d}
              threads={threads}
              active={active === 'pending' ? undefined : active}
              anchor={anchor}
              choose={(t) => {
                if (t && (t.version !== d.version || dirty) && !demo && t.anchor.type !== 'project') {
                  pointTo(t)
                  api<Detail>(path + '/versions/' + t.version)
                    .then(preview)
                    .catch((e) => say(message(e)))
                  return
                }
                choose(t)
              }}
              cancel={() => {
                locate(undefined)
                if (active === 'pending') focus(undefined)
              }}
              close={() => showRight(false)}
              canEdit={allowed}
              canComment={comment}
              send={send}
            />
          </div>
        )}
      </main>
      {toast && (
        <div role="status" className="toast">
          {toast}
        </div>
      )}
      {modal === 'projects' && !shared && (
        <ProjectSpace
          projects={projects}
          current={d}
          demo={demo}
          refresh={setProjects}
          close={modalClose}
          open={(id) => {
            if (id !== d.id) {
              if (!leave()) return
              visit(id)
            } else if (window.innerWidth < 1180) showLeft(false)
            modalClose()
          }}
          create={() => {
            if (!leave()) return
            modalClose()
            create()
          }}
        />
      )}
      {(modal === 'share' || modal === 'mcp') && (
        <Modal title={modal === 'share' ? '分享与权限' : '连接 AI'} close={modalClose}>
          {demo ? (
            <AccessPreview
              d={d}
              mcp={modal === 'mcp'}
              save={() => {
                modalClose()
                openAuth(d, true)
              }}
            />
          ) : (
            <Access detail={baseline} mcp={modal === 'mcp'} />
          )}
        </Modal>
      )}
      {modal === 'guide' && !shared && (
        <WorkspaceSection key="guide">
          <DesignGuideDialog
            baseline={baseline}
            initial={d.design.guide}
            demo={demo}
            dirty={dirty}
            editable={allowed}
            blocked={!!canvas.conflict || !!remote || busy}
            close={modalClose}
            compare={(past) => {
              modalClose()
              pointTo(undefined)
              preview(past)
            }}
            save={() => {
              modalClose()
              openSave()
            }}
            apply={(guide) => {
              if (!allowed || canvas.conflict || remote || busy) return
              if (!equalDesign(guide, d.design.guide)) {
                const next = { ...d.design }
                if (guide) next.guide = guide
                else delete next.guide
                if (!edits.save(next)) return
              }
              modalClose()
              if (window.innerWidth < 1180) showLeft(false)
              if (guide?.kind === 'ui') runPage(reviewPage.id, 'edit')
              else say('已选择' + guideLabel(guide) + '，保存版本后生效。')
            }}
          />
        </WorkspaceSection>
      )}
      {modal === 'save' && (
        <Modal title={'保存为 v' + (d.version + 1)} close={modalClose}>
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault()
              save()
            }}
          >
            <p className="muted">
              将需求文档和 {d.design.pages.length} 个画板保存为新草稿。原版本的讨论与交付记录会保留。
            </p>
            <label>
              版本说明
              <textarea
                autoFocus
                maxLength={500}
                value={summary}
                placeholder="说明本次调整，便于研发核对"
                onChange={(e) => describe(e.target.value)}
              />
            </label>
            <Notice>{error}</Notice>
            <div className="actions">
              <ConfirmAction
                label="重置共享草稿"
                question={'恢复到 v' + baseline.version + '？所有编辑成员的共享草稿将被清除。'}
                confirm="重置草稿"
                disabled={busy}
                onConfirm={() => {
                  live?.replace(baseline.document)
                  canvas.edit(baseline.design)
                  modify(baseline)
                  modalClose()
                }}
              />
              <button className="primary" disabled={busy}>
                保存版本
              </button>
            </div>
          </form>
        </Modal>
      )}
      {modal === 'conflict' && remote && (
        <Modal title="项目已有更新" close={modalClose} wide>
          <WorkspaceSection key="reconcile">
            <Reconcile
              key={remote.version}
              base={baseline}
              local={d}
              remote={remote}
              accept={(merged) => {
                if (merged !== remote) afterMerge.current = merged
                replace(remote)
                modify(merged)
                modalClose()
              }}
            />
          </WorkspaceSection>
        </Modal>
      )}
      {old && (
        <WorkspaceSection key="review">
          <ReviewModal
            past={old}
            comparePage={!historical ? reviewPage.id : undefined}
            now={d}
            thread={historical}
            number={threads.findIndex((t) => t.id === historical?.id) + 1}
            close={() => {
              preview(undefined)
              pointTo(undefined)
            }}
          />
        </WorkspaceSection>
      )}
      {modal === 'password' && <PasswordDialog close={modalClose} />}
    </div>
  )
}
