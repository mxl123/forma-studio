import { useEffect, useEffectEvent, useRef, useState, Activity, lazy } from 'react'
import { createRoot } from 'react-dom/client'
import { RefreshCw } from 'lucide-react'
import {
  api,
  ApiError,
  message,
  expectUser,
  sampleDoc,
  type AppConfig,
  type Detail,
  type Project,
  type User,
  type Tab,
} from './core'
import { travelDesign } from './travelExample'
import { primarySample } from './primarySample'
import { Logo, Loading, Modal, Notice } from './ui'
import { Auth, Create } from './Account'
import './style.css'
import './studio.css'
import ProjectHome from './ProjectHome'
import { edition } from '@edition'
import type { EditionRoute, EditionRouteContext } from './edition'

import { hasWebUpdate, reloadOnce } from './webUpdate'
import { WorkspaceSection } from './WorkspaceSection'
import { projectEntry, workspaceLink, workspaceRoute, type WorkspaceView } from './workspaceRoute'

const loadWorkspace = () => import('./Workspace')
const Workspace = lazy(loadWorkspace)
const Manual = lazy(async () => {
  const [{ WorkspaceManual }, extension] = await Promise.all([
    import('./WorkspaceManual'),
    edition.loadWorkspaceGuide?.(),
  ])
  return { default: (props: EditionRouteContext) => <WorkspaceManual {...props} extension={extension} /> }
})
const manualRoute: EditionRoute = {
  title: '操作说明',
  match: (hash) => hash === '#guide' || hash.startsWith('#guide/'),
  needsProjects: false,
  render: (ctx) => (
    <WorkspaceSection>
      <Manual {...ctx} />
    </WorkspaceSection>
  ),
}
const j = (p: string) => encodeURIComponent(p)

const example = primarySample.detail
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
  design: travelDesign(),
}
const examples: Detail[] = [example, travelExample]
function App() {
  const [landing, land] = useState<Tab>('design')
  const [hash, setHash] = useState(location.hash)
  const workspace = workspaceRoute(hash)
  const { route, code } = workspace ?? { route: undefined, code: '' }
  const matchedRoute = !route ? [...edition.routes, manualRoute].find((item) => item.match(hash)) : undefined
  const skipLibrary = matchedRoute?.needsProjects === false
  // Retain the shell when moving between sections of a self-contained route.
  const loadKey = skipLibrary ? (matchedRoute.group ?? matchedRoute) : (workspace?.base ?? hash)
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
  const started = useRef(false)
  const [updateAvailable, setUpdateAvailable] = useState(false)
  const [postponed, setPostponed] = useState(false)
  const canRestart = useEffectEvent(
    () => !locked && !auth && !creating && !leaveCheck.current && !document.querySelector('dialog[open]'),
  )

  // A mounted editor may contain local changes. Never reload it in the
  // background, even while re-authentication suspends its effects.
  useEffect(() => {
    if (postponed || updateAvailable) return
    let live = true
    const check = async () => {
      if (!document.hidden && (await hasWebUpdate()) && live) setUpdateAvailable(true)
    }
    const timer = d && ready ? setInterval(check, 120000) : undefined
    if (d && ready) document.addEventListener('visibilitychange', check)
    window.addEventListener('vite:preloadError', check)
    return () => {
      live = false
      clearInterval(timer)
      document.removeEventListener('visibilitychange', check)
      window.removeEventListener('vite:preloadError', check)
    }
  }, [d, ready, postponed, updateAvailable])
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
      if (!locked && workspace && workspace.base === workspaceRoute(location.hash)?.base) {
        setHash(location.hash)
        return
      }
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
  function visit(id?: string, target?: Tab) {
    const { view, href: next } = projectEntry(id, target)
    land(view)
    if (next !== location.hash) history.pushState(null, '', next || '/')
    setHash(next)
    setRetry((n) => n + 1)
  }
  function changeView(view: WorkspaceView) {
    if (locked || !workspace || workspace.base !== workspaceRoute(location.hash)?.base) return
    const next = workspaceLink(workspace.base, view)
    if (next === location.hash) return
    history.pushState(null, '', next)
    setHash(next)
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
    // Check the shell in parallel with route data, before importing a workspace
    // from the old bundle. First visits already have a fresh no-store document.
    const switching = started.current
    started.current = true
    const check = async () => {
      if (switching && (await hasWebUpdate()) && live && location.hash === hash) {
        if (canRestart() && reloadOnce()) return true
        setUpdateAvailable(true)
      }
      if (live && (route || hash === '#sample' || hash === '#sample/travel'))
        void loadWorkspace().catch(() => {})
      return false
    }
    const restarting = check()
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
      expectUser(user, loadedConfig.workspaceId)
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
      .finally(async () => {
        if (!(await restarting) && live) setReady(true)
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
          <WorkspaceSection key={d.id}>
            <Workspace
              {...{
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
              }}
              leaveCheck={leaveCheck}
              initial={d}
              landing={workspace?.view === 'edit' ? 'design' : (workspace?.view ?? landing)}
              requestedView={workspace?.view}
              changeView={changeView}
            />
          </WorkspaceSection>
        </Activity>
      )}
      {updateAvailable && !postponed && !locked && !creating && !auth && (
        <aside className="web-update" role="status">
          <span>有新版本{d ? '，请先确认修改已同步' : ''}</span>
          <button type="button" onClick={() => setPostponed(true)}>
            稍后
          </button>
          <button type="button" onClick={() => location.reload()}>
            刷新更新
          </button>
        </aside>
      )}
      {locked && me && (
        <main className="welcome">
          <section className="reauth">
            <Logo />
            <h2>重新登录</h2>
            <Notice>{renewError}</Notice>
            <AuthView signup={false} reauth={me} done={renew} initialConfig={config} />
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
          <AuthView done={login} signup={auth === 'signup'} initialConfig={config} />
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
createRoot(document.getElementById('root')!).render(<App />)
