import { CanvasConflict } from './CanvasConflict'
import {
  useEffect,
  useRef,
  useState,
  Activity,
  Fragment,
  lazy,
  Suspense,
  Component,
  type ReactNode,
} from 'react'
import { createRoot } from 'react-dom/client'
import {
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
  LogOut,
  KeyRound,
  LockKeyhole,
  Sparkles,
  PencilLine,
  List,
  PanelsTopLeft,
  FolderOpen,
  Keyboard,
  RefreshCw,
  Copy,
  Save,
} from 'lucide-react'
import {
  api,
  ApiError,
  message,
  expectUser,
  sampleDoc,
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
import { makePrototype } from './protoData'
import type { LayerControls } from './layerActions'
import { PageRow } from './PageRow'
import type { RunPage } from './pageActions'
import { useCanvasEdits } from './useCanvasEdits'
import { LayerList } from './DesignNav'
import { ProjectSpace, DeviceIcon } from './ProjectSpace'
import { invitationDesign, invitationDoc, invitationThreads } from './invitation'
import { Avatar, Logo, Loading, Modal, Notice } from './ui'
import { Auth, Create, Password } from './Account'
import { Access, AccessPreview, sampleMembers } from './Access'
import { DocOutline } from './DocOutline'
import { DocumentView } from './Document'
import { Threads } from './Threads'
import { ReviewInbox } from './Workflow'
import { useLiveDocument } from './LiveDocument'
import { useCanvas } from './useCanvas'
import { equalDesign } from './canvasMerge'
import { Appearance, Thumbnail } from './Appearance'
import './style.css'
import './studio.css'
import ProjectHome from './ProjectHome'
import { edition } from '@edition'

const Prototype = lazy(async () => ({ default: (await import('./Prototype')).Prototype }))
const Delivery = lazy(async () => ({ default: (await import('./Delivery')).Delivery }))
const Reconcile = lazy(async () => ({ default: (await import('./Delivery')).Reconcile }))
const ReviewModal = lazy(async () => ({ default: (await import('./Delivery')).ReviewModal }))

const example: Detail = {
  id: 'sample',
  version: 1,
  kind: 'app',
  role: 'owner',
  status: 'review',
  title: '新功能评审 · 成员邀请',
  author: '许知夏',
  updatedAt: new Date().toISOString(),
  document: invitationDoc,
  design: invitationDesign(),
}
const travelExample: Detail = {
  id: 'sample-travel',
  version: 1,
  kind: 'app',
  role: 'owner',
  status: 'approved',
  title: '漫游旅行 App',
  author: '林远',
  updatedAt: new Date().toISOString(),
  document: sampleDoc,
  design: makePrototype('app'),
}
const examples: Detail[] = [example, travelExample]
const tabs: [Tab, string, typeof FileText][] = [
  ['design', '原型', Layers],
  ['doc', '需求文档', FileText],
  ['delivery', '交付', PackageCheck],
]
const j = (p: string) => encodeURIComponent(p)
const mobile = () => matchMedia('(max-width: 960px)').matches

// A tab left open over a deployment may request an old asset. Keep the
// workspace and its pending saves mounted, and let the user decide when to reload.
class WorkspaceSection extends Component<{ children: ReactNode }> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  render() {
    if (this.state.failed)
      return (
        <div className="loading" role="alert" style={{ minHeight: '100%', padding: 16, flexWrap: 'wrap' }}>
          <span>此区域加载失败，请确认修改已同步后刷新。</span>
          <button className="soft" onClick={() => location.reload()}>
            <RefreshCw />
            刷新页面
          </button>
        </div>
      )
    return <Suspense fallback={<Loading />}>{this.props.children}</Suspense>
  }
}

function App() {
  const [landing, land] = useState<Tab>('design')
  const [hash, setHash] = useState(location.hash)
  const [, route, code] = /^#(share|project)\/([a-zA-Z0-9_-]+)$/.exec(hash) ?? []
  const matchedRoute = !route ? edition.routes.find((item) => item.match(hash)) : undefined
  const skipLibrary = matchedRoute?.needsProjects === false
  // Retain the shell when moving between sections of a self-contained route.
  const loadKey = skipLibrary ? matchedRoute : hash
  const [me, setMe] = useState<User | null>()
  const [config, setConfig] = useState<AppConfig | null>(null)
  const [projects, setProjects] = useState<Project[]>([])
  const [d, setDetail] = useState<Detail | null>(null)
  const [error, setError] = useState('')
  const leaveCheck = useRef<(() => boolean) | undefined>(undefined)
  const afterLogin = useRef(false)
  const refreshID = useRef(0)
  const [auth, setAuth] = useState<'signup' | 'login'>()
  const [creating, setCreating] = useState(false)
  const [copy, setCopy] = useState<Detail>()
  const [ready, setReady] = useState(false)
  const [locked, lock] = useState(false)
  const [renewError, renewWarn] = useState('')
  useEffect(() => {
    const check = () => {
      if (me) {
        setCreating(false)
        lock(true)
      }
    }
    window.addEventListener('forma:reauth', check)
    return () => window.removeEventListener('forma:reauth', check)
  }, [me])
  async function renew(u: User) {
    if (!me || u.id !== me.id) {
      renewWarn('请使用原账号重新登录')
      return
    }
    try {
      if (d) await api('/projects/' + d.id + '/versions')
      else {
        refreshID.current++
        setProjects(await api<Project[]>('/projects'))
      }
      lock(false)
      renewWarn('')
    } catch (e) {
      if (e instanceof ApiError && e.status === 404) {
        lock(false)
        privateError(e)
      } else renewWarn(message(e))
    }
  }
  const [retry, setRetry] = useState(0)
  const shared = route === 'share'
  useEffect(() => {
    const go = () => {
      if (hash === location.hash) return
      // Activity disconnects workspace effects while re-authenticating.
      // Keep its draft mounted until the user signs back in or explicitly discards it.
      if (locked || (leaveCheck.current && !leaveCheck.current())) {
        history.pushState(null, '', hash || '/')
        return
      }
      land('design')
      setAuth(undefined)
      afterLogin.current = false
      setCreating(false)
      setCopy(undefined)
      setHash(location.hash)
    }
    window.addEventListener('hashchange', go)
    return () => window.removeEventListener('hashchange', go)
  }, [hash, locked])
  function navigate(nextHash: string) {
    if (locked || (leaveCheck.current && !leaveCheck.current())) return
    const normalized = nextHash && !nextHash.startsWith('#') ? '#' + nextHash : nextHash
    if (normalized !== location.hash) history.pushState(null, '', normalized || '/')
    setHash(normalized)
  }
  function visit(id?: string, target: Tab = 'design') {
    land(target)
    const next =
      id === 'sample'
        ? '#sample'
        : id === 'sample-travel'
          ? '#sample/travel'
          : id
            ? '#project/' + id
            : ''
    if (next !== location.hash) history.pushState(null, '', next || '/')
    setHash(next)
    setRetry((n) => n + 1)
  }
  function created(item: Detail) {
    setCreating(false)
    setCopy(undefined)
    visit(item.id)
  }
  useEffect(() => {
    let live = true
    setError('')
    setReady(false)
    setDetail(null)
    async function load() {
      if (shared) {
        const item = await api<Detail>('/shared/' + j(code))
        if (live) setDetail(item)
        return
      }
      const loadedConfig = await api<AppConfig>('/config')
      if (!live) return
      setConfig(loadedConfig)
      const { user } = loadedConfig
      expectUser(user)
      setMe(user)
      if (!user) {
        setProjects([])
        if (route === 'project') {
          setAuth('login')
          return
        }
        if (hash === '#sample') setDetail(example)
        else if (hash === '#sample/travel') setDetail(travelExample)
        return
      }
      if (skipLibrary) {
        setProjects([])
        return
      }
      const [list, item] = await Promise.all([
        api<Project[]>('/projects'),
        route === 'project' ? api<Detail>('/projects/' + j(code)) : null,
      ])
      if (!live) return
      setProjects(list)
      setDetail(item)
    }
    load()
      .catch((e) => {
        if (live) setError(message(e))
      })
      .finally(() => {
        if (live) setReady(true)
      })
    return () => {
      live = false
    }
  }, [loadKey, retry])
  useEffect(() => {
    if (!shared || !d) return
    let live = true
    const check = async () => {
      if (document.hidden) return
      const response = await fetch('/api/shared/' + j(code), {
        method: 'HEAD',
        signal: AbortSignal.timeout(10000),
      }).catch(() => undefined)
      if (live && response?.status === 404) {
        setDetail(null)
        setError('此分享已过期或已被撤销。')
      }
    }
    const id = setInterval(check, 30000)
    document.addEventListener('visibilitychange', check)
    return () => {
      live = false
      clearInterval(id)
      document.removeEventListener('visibilitychange', check)
    }
  }, [shared, d])
  useEffect(() => {
    if (!me || !ready || d || error || shared || creating || locked || skipLibrary) return
    let stop = false
    const refresh = async () => {
      if (document.hidden) return
      const seq = ++refreshID.current
      const list = await api<Project[]>('/projects').catch(() => undefined)
      if (!stop && list && refreshID.current === seq) setProjects(list)
    }
    const timer = setInterval(refresh, 15000)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      stop = true
      clearInterval(timer)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [me, ready, d, error, shared, creating, locked, skipLibrary])
  async function logout() {
    try {
      await api('/logout', {})
      setCopy(undefined)
      setMe(null)
      visit()
    } catch (e) {
      if (!(e instanceof ApiError && e.status === 401)) setError(message(e))
    }
  }
  function login(u: User) {
    setAuth(undefined)
    setMe(u)
    setRetry((n) => n + 1)
    if (hash === '#sample' || hash === '#sample/travel') {
      history.replaceState(null, '', '/')
      setHash('')
    }
    if (copy || afterLogin.current) setCreating(true)
    afterLogin.current = false
  }
  function openAuth(item?: Detail, signup = false) {
    setCopy(item)
    setAuth(signup ? 'signup' : 'login')
  }
  function create() {
    if (me) setCreating(true)
    else {
      afterLogin.current = true
      openAuth(undefined, true)
    }
  }
  const privateError = (e: unknown) => {
    if (e instanceof ApiError && e.status === 404) {
      setError(message(e))
      setDetail(null)
    }
  }
  const extraRoute = error ? undefined : matchedRoute
  const pageTitle = extraRoute?.title ?? (d && (route || hash.startsWith('#sample')) ? d.title : '')
  useEffect(() => {
    document.title = pageTitle ? `${pageTitle} · ${edition.name}` : `${edition.name} 原型协作`
  }, [pageTitle])
  if (!ready) return <Loading />
  const HomeView = edition.overrides.ProjectHome ?? ProjectHome
  const AuthView = edition.overrides.Auth ?? Auth
  return (
    <>
      {extraRoute ? (
        <Activity mode={locked ? 'hidden' : 'visible'}>
          {extraRoute.render({
            hash,
            me: me ?? null,
            projects,
            config,
            navigate,
            visit,
            openAuth: () => openAuth(),
            openSignup: () => openAuth(undefined, true),
            logout,
          })}
        </Activity>
      ) : !error && !d && !route ? (
        <Activity mode={locked ? 'hidden' : 'visible'}>
          <HomeView
            projects={projects}
            me={me ?? null}
            example={example}
            examples={examples}
            config={config}
            navigate={navigate}
            visit={visit}
            create={create}
            login={() => openAuth()}
            logout={logout}
            archive={(id, archived) => {
              refreshID.current++
              setProjects((prev) => prev.map((p) => (p.id === id ? { ...p, archived } : p)))
            }}
            remove={(id) => {
              refreshID.current++
              setProjects((prev) => prev.filter((p) => p.id !== id))
            }}
          />
        </Activity>
      ) : error || !d ? (
        <main className="welcome">
          <section>
            <Logo />
            {error ? (
              <>
                <h1>暂时无法打开项目</h1>
                <p>{error}</p>
                <button className="soft" onClick={() => setRetry((n) => n + 1)}>
                  <RefreshCw />
                  重试
                </button>{' '}
                <button className="primary" onClick={() => visit()}>
                  返回工作空间
                </button>
              </>
            ) : (
              <>
                <h1>请先登录</h1>
                <p>仅受邀的成员可以打开这个项目。</p>
                <button className="primary" onClick={() => openAuth()}>
                  登录
                </button>{' '}
                <button className="soft" onClick={() => visit()}>
                  返回首页
                </button>
              </>
            )}
          </section>
        </main>
      ) : (
        <Activity mode={locked ? 'hidden' : 'visible'}>
          <Workspace
            key={d.id}
            {...{ me, config, projects, setProjects, navigate, visit, logout, openAuth, create, shared, privateError }}
            leaveCheck={leaveCheck}
            initial={d}
            landing={landing}
          />
        </Activity>
      )}
      {locked && me && (
        <main className="welcome">
          <section>
            <Logo />
            <h2>重新登录</h2>
            <Notice>{renewError}</Notice>
            <AuthView signup={false} reauth={me} done={renew} />
            <button
              className="danger"
              onClick={() => {
                if (confirm('放弃本页所有未保存的内容并退出？')) {
                  lock(false)
                  visit()
                }
              }}
            >
              放弃本页内容
            </button>
          </section>
        </main>
      )}
      {auth && (
        <Modal
          title={'欢迎使用 ' + edition.name}
          close={() => {
            setAuth(undefined)
            afterLogin.current = false
            setCopy(undefined)
          }}
        >
          <AuthView done={login} signup={auth === 'signup'} />
        </Modal>
      )}
      {creating && me && (
        <Modal
          title={copy ? '保存为私有项目' : '新建项目'}
          close={() => {
            setCreating(false)
            setCopy(undefined)
          }}
        >
          <Create done={created} example={copy} />
        </Modal>
      )}
    </>
  )
}
type WorkspaceProps = {
  leaveCheck: { current: (() => boolean) | undefined }
  landing: Tab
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
type Dialog = 'projects' | 'keys' | 'password' | 'share' | 'mcp' | 'save' | 'rename' | 'conflict' | 'account'
function Workspace({
  leaveCheck,
  landing,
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
  const [baseline, base] = useState(initial)
  const [d, modify] = useState(initial)
  const [tab, switchTab] = useState<Tab>(landing)
  const [left, showLeft] = useState(!shared && landing !== 'delivery' && window.innerWidth >= 1180)
  const [right, showRight] = useState(!shared && landing !== 'delivery' && !mobile())
  const [readingView, setReadingView] = useState<HTMLDivElement | null>(null)
  const panels = useRef({ left: window.innerWidth >= 1180, right: !mobile() })
  useEffect(() => {
    if (shared || tab === 'delivery') return
    const wide = matchMedia('(min-width:1180px)')
    const narrow = matchMedia('(max-width:960px)')
    const sidebar = () => showLeft(wide.matches)
    const chat = () => {
      showRight(!narrow.matches)
      if (!wide.matches) showLeft(false)
    }
    wide.addEventListener('change', sidebar)
    narrow.addEventListener('change', chat)
    return () => {
      wide.removeEventListener('change', sidebar)
      narrow.removeEventListener('change', chat)
    }
  }, [shared, tab])
  const [canvasMode, setCanvasMode] = useState<Mode>('review')
  const immersive = canvasMode !== 'review'
  const editingDesign = canvasMode === 'edit' && !!edition.slots.designTools
  const [modal, show] = useState<Dialog>()
  const [query, findPage] = useState('')
  const [compact, setCompact] = useState(false)
  const [members, setMembers] = useState<Member[]>(demo ? sampleMembers : [])
  const [summary, describe] = useState('')
  const [name, rename] = useState(d.title)
  const [busy, setBusy] = useState(false)
  const [error, warn] = useState('')
  const [toast, say] = useState('')
  const [threads, update] = useState<Thread[]>(() => (demo && initial.id === 'sample' ? invitationThreads() : []))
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
    if (demo && action === 'save') {
      openAuth(d, true)
      return
    }
    warn('')
    show(action)
  }
  function change(patch: Partial<Detail>) {
    modify((prev) => ({ ...prev, ...patch }))
  }
  function openSave() {
    if (!dirty || !allowed) return
    if (canvas.conflict) return
    if (remote) {
      show('conflict')
      return
    }
    requireAccount('save')
  }
  function go(next: Tab) {
    switchTab(next)
    if (next !== tab) {
      setCanvasMode('review')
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
        showRight(!mobile() && (panels.current.right || right))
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
      go('design')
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
    if (mobile()) showLeft(false)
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
    if (mobile() && t.anchor.type !== 'project') showRight(false)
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
          : [
              ...old,
              { id: uuid(), anchor: a!, messages: [m], createdAt, version: 1, resolved: false },
            ],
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
      if ((event.metaKey || event.ctrlKey) && event.key === 's') {
        event.preventDefault()
        if (!modal && !document.querySelector('dialog[open]')) openSave()
      }
      if (event.key === 'Escape' && !modal && !document.querySelector('dialog[open]')) {
        if (window.innerWidth < 1180) showLeft(false)
        if (mobile()) showRight(false)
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
  const toggleLeft = () => {
    showLeft(!left)
    if (mobile()) showRight(false)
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
            <button
              className="title-btn"
              disabled={!allowed}
              title={allowed ? '编辑项目名称 · ' + d.title : d.title}
              onClick={() => {
                rename(d.title)
                show('rename')
              }}
            >
              <span className="truncate">{d.title}</span>
              {allowed && <PencilLine size={14} />}
            </button>
            <button
              className={'badge ' + (dirty ? 'draft' : d.status)}
              title="交付状态"
              onClick={() => go('delivery')}
            >
              {dirty ? (demo ? '未保存' : unsynced ? '编辑中' : '协作草稿') : statuses[d.status]}
            </button>
          </div>
        </div>
        <nav className="seg top-tabs" aria-label="项目视图">
          {tabs.map(([key, label, Icon]) => (
            <Fragment key={key}>
              <button
                aria-current={key === tab && !editingDesign ? 'page' : undefined}
                className={key === tab && !editingDesign ? 'on' : ''}
                onClick={() => {
                  if (key === 'design' && editingDesign) {
                    select({ id: reviewPage.id, tick: Date.now(), mode: 'review' })
                  } else go(key)
                }}
              >
                <Icon />
                {label}
              </button>
              {key === 'design' && allowed && edition.slots.designTools && (
                <button
                  type="button"
                  aria-current={editingDesign ? 'page' : undefined}
                  className={editingDesign ? 'design-entry on' : 'design-entry'}
                  onClick={() => {
                    if (!editingDesign) runPage(reviewPage.id, 'edit')
                  }}
                >
                  <PencilLine />
                  UI 设计
                </button>
              )}
            </Fragment>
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
              <button
                className="ai-button"
                aria-label="连接 AI"
                title="连接 AI 客户端"
                onClick={() => requireAccount('mcp')}
              >
                <Sparkles />
                <span>连接 AI</span>
              </button>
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
                  detail={d}
                  me={me ?? null}
                  shared={shared}
                  demo={demo}
                  config={config}
                  navigate={navigate}
                />
              )}
              <button
                className="primary share-btn"
                aria-label="分享项目"
                title="分享项目"
                onClick={() => requireAccount('share')}
              >
                <Share />
              </button>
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
              showLeft(false)
              if (mobile()) showRight(false)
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
            <div className="row side-head">
              <h3>
                {tab === 'doc' ? '原型画板' : '原型页面'} <small>{d.design.pages.length}</small>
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
                      {!compact && (
                        <small className={count ? 'has-pending' : ''}>
                          {count ? count + ' 条待处理' : '无待处理批注'}
                        </small>
                      )}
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
                  <button onClick={() => show('keys')}>
                    <Keyboard />
                    快捷键
                  </button>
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
              <button className="account" onClick={() => (demo ? openAuth() : show('account'))}>
                <Avatar name={me?.name ?? '访客'} illustrated={demo} />
                <span className="truncate">{me?.name ?? '登录或注册'}</span>
                <ChevronRight />
              </button>
              <Appearance />
            </div>
          </aside>
        )}
        <div className="center">
          {tab === 'design' ? (
            <WorkspaceSection key="design">
              <Prototype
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
                onImmersive={(_, mode) => setCanvasMode(mode)}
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
                preview={
                  demo
                    ? {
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
                transition={transition}
                restore={(v) => {
                  if (editing && (!live?.ready || !confirm('恢复将同步到所有编辑成员的工作草稿。确定继续？')))
                    return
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
      {modal === 'keys' && (
        <Modal title="快捷键" close={modalClose}>
          <div className="key-list">
            {[
              ['保存版本', '⌘ S'],
              ['发送讨论', '⌘ Enter'],
              ['选择工具 / 框选', 'V / M'],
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
        </Modal>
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
      {modal === 'rename' && (
        <Modal title="项目名称" close={modalClose}>
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault()
              if (name.trim() !== d.title) change({ title: name.trim() })
              modalClose()
            }}
          >
            <input
              aria-label="项目名称"
              autoFocus
              value={name}
              maxLength={100}
              onChange={(e) => rename(e.target.value)}
            />
            <button className="primary" disabled={!name.trim()}>
              应用到草稿
            </button>
          </form>
        </Modal>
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
              将需求文档和 {d.design.pages.length} 个原型页面保存为新草稿。原版本的讨论与交付记录会保留。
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
              <button
                type="button"
                className="soft danger"
                disabled={busy}
                onClick={() => {
                  if (confirm('将文档与画布恢复到已保存版本？这会清除所有编辑成员的共享草稿。')) {
                    live?.replace(baseline.document)
                    canvas.edit(baseline.design)
                    modify(baseline)
                    modalClose()
                  }
                }}
              >
                重置共享草稿
              </button>
              <button className="primary" disabled={busy}>
                保存版本
              </button>
            </div>
          </form>
        </Modal>
      )}
      {modal === 'conflict' && remote && (
        <Modal title="项目已有更新" close={modalClose}>
          <WorkspaceSection key="reconcile">
            <Reconcile
              key={remote.version}
              base={baseline}
              local={d}
              remote={remote}
              compare={() => {
                pointTo(undefined)
                preview(remote)
              }}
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
      {modal === 'password' && (
        <Modal title="修改密码" close={modalClose}>
          <Password
            done={() => {
              show(undefined)
              window.dispatchEvent(new Event('forma:reauth'))
            }}
          />
        </Modal>
      )}
      {modal === 'account' && me && (
        <Modal title="我的账号" close={modalClose}>
          <div className="stack">
            <div className="row">
              <Avatar name={me.name} />
              <b className="fill">{me.name}</b>
            </div>
            <p className="muted">把用户名提供给项目负责人，即可受邀加入其他项目。</p>
            <button className="soft" onClick={() => show('password')}>
              <KeyRound />
              修改密码
            </button>
            <button
              className="soft danger"
              onClick={() => {
                if (leave()) logout()
              }}
            >
              <LogOut />
              退出登录
            </button>
          </div>
        </Modal>
      )}
    </div>
  )
}

createRoot(document.getElementById('root')!).render(<App />)
