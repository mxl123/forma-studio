import { useEffect, useState, useRef, type MouseEvent } from 'react'
import {
  Archive,
  ArchiveRestore,
  Search,
  Grid2X2,
  List,
  Plus,
  FolderOpen,
  X,
  LogOut,
  KeyRound,
  SearchX,
  Trash2,
} from 'lucide-react'
import {
  api,
  message,
  relative,
  roles,
  kinds,
  statuses,
  type AppConfig,
  type Project,
  type Detail,
  type User,
  type Tab,
} from './core'
import { edition } from '@edition'
import { type Design } from './protoData'
import { Avatar, Logo, Modal, Notice } from './ui'
import { Password } from './Account'
import { DeviceIcon } from './ProjectSpace'
import { ReviewInbox } from './Workflow'
import { Appearance } from './Appearance'
import { ProjectCover } from './ProjectCover'
import { filters, libraryItems, type Filter } from './projectLibrary'
import './project-home.css'

export type ProjectHomeProps = {
  projects: Project[]
  me: User | null
  example: Detail
  examples?: Detail[]
  config?: AppConfig | null
  navigate?: (nextHash: string) => void
  visit: (id?: string, tab?: Tab) => void
  create: () => void
  login: () => void
  logout: () => void
  archive: (id: string, value: boolean) => void
  remove?: (id: string) => void
}
function Cover({ item, example }: { item: Project; example?: Detail }) {
  const element = useRef<HTMLSpanElement>(null)
  const [design, set] = useState<Design | undefined>(example?.design)
  useEffect(() => {
    const el = element.current
    if (!el || example) return
    const ctrl = new AbortController()
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return
        observer.disconnect()
        api<Design>('/projects/' + encodeURIComponent(item.id) + '/cover', undefined, 'GET', ctrl.signal)
          .then((d) => {
            if (!ctrl.signal.aborted) set(d)
          })
          .catch(() => {})
      },
      { rootMargin: '160px' },
    )
    observer.observe(el)
    return () => {
      observer.disconnect()
      ctrl.abort()
    }
  }, [item.id, example])
  return (
    <span ref={element} className="ph-image" aria-hidden="true">
      <ProjectCover projectId={item.id} design={design} title={item.title} kind={item.kind} />
    </span>
  )
}

export default function ProjectHome({
  me,
  example,
  examples,
  projects,
  config = null,
  navigate = () => {},
  visit,
  login,
  create,
  logout,
  archive,
  remove,
}: ProjectHomeProps) {
  const HomeTopBarExtra = edition.slots.homeTopBarExtra
  const HomeHeaderExtra = edition.slots.homeHeaderExtra
  const [tab, choose] = useState<Filter>('all')
  const [query, search] = useState('')
  const [list, toggleList] = useState(() => {
    try {
      return localStorage.getItem('forma:layout') === 'list'
    } catch {
      return false
    }
  })
  const [panel, show] = useState<'account' | 'password'>()
  const [deleting, setDeleting] = useState<Project>()
  const [notice, warn] = useState('')
  const [busy, setBusy] = useState('')
  const [last, setLast] = useState<Project>()
  const input = useRef<HTMLInputElement>(null)
  const sampleList = examples && examples.length > 0 ? examples : [example]
  const items = me ? libraryItems(projects, tab, query) : sampleList
  useEffect(() => {
    if (!last) return
    const timeout = setTimeout(() => setLast(undefined), 5200)
    return () => clearTimeout(timeout)
  }, [last])
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (
        e.key === '/' &&
        input.current &&
        !document.querySelector('dialog[open]') &&
        !(e.target instanceof HTMLElement && (e.target.matches('input, textarea, select') || e.target.isContentEditable))
      ) {
        e.preventDefault()
        input.current.focus()
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [])
  function open(e: MouseEvent<HTMLAnchorElement>, item: Project) {
    if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || e.button !== 0) return
    e.preventDefault()
    visit(item.id)
  }
  async function file(p: Project, undo = false) {
    if (busy) return
    setBusy(p.id)
    warn('')
    const value = !p.archived
    try {
      await api('/projects/' + encodeURIComponent(p.id) + '/archive', { archived: value })
      archive(p.id, value)
      setLast(undo ? undefined : { ...p, archived: value })
    } catch (e) {
      warn(message(e))
    } finally {
      setBusy('')
    }
  }
  async function confirmDelete() {
    if (!deleting || busy) return
    const target = deleting
    setBusy(target.id)
    warn('')
    try {
      await api('/projects/' + encodeURIComponent(target.id), undefined, 'DELETE')
      setDeleting(undefined)
      if (last?.id === target.id) setLast(undefined)
      remove?.(target.id)
    } catch (e) {
      warn(message(e))
      setDeleting(undefined)
    } finally {
      setBusy('')
    }
  }
  function change(filter: Filter) {
    choose(filter)
    search('')
    warn('')
  }
  function layout(next: boolean) {
    toggleList(next)
    try {
      localStorage.setItem('forma:layout', next ? 'list' : 'grid')
    } catch {}
  }
  return (
    <div className="ph">
      <header className="ph-top">
        <div className="ph-limit">
          <Logo />
          <div className="ph-actions">
            {HomeTopBarExtra && (
              <HomeTopBarExtra me={me} projects={projects} config={config} navigate={navigate} visit={visit} />
            )}
            {me && <ReviewInbox hideEmpty open={(id) => visit(id, 'delivery')} />}
            <Appearance />
            {me ? (
              <button
                className="ph-user bare"
                title={me.name}
                aria-label="我的账号"
                onClick={() => show('account')}
              >
                <Avatar name={me.name} />
              </button>
            ) : (
              <button className="soft" onClick={login}>
                登录
              </button>
            )}
          </div>
        </div>
      </header>
      <main className="ph-limit ph-body">
        <div className="ph-title">
          <h1>{me ? '我的项目' : '示例项目'}</h1>
          <div className="row">
            {HomeHeaderExtra && (
              <HomeHeaderExtra me={me} projects={projects} config={config} navigate={navigate} visit={visit} />
            )}
            <button className="primary" onClick={create}>
              <Plus />
              新建项目
            </button>
          </div>
        </div>
        {me && (
          <div className="ph-controls">
            <nav aria-label="筛选项目">
              {(Object.keys(filters) as Filter[]).map((key) => (
                <button key={key} aria-pressed={tab === key} onClick={() => change(key)}>
                  {filters[key]}
                </button>
              ))}
            </nav>
            <div className="ph-display">
              <label className="ph-search">
                <Search size={16} />
                <input
                  ref={input}
                  aria-label="搜索项目"
                  type="search"
                  placeholder="搜索项目"
                  value={query}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape' && !query) e.currentTarget.blur()
                  }}
                  onChange={(e) => search(e.target.value)}
                />
                {!query && <kbd>/</kbd>}
              </label>
              <div className="ph-layout">
                <button
                  aria-pressed={!list}
                  aria-label="网格视图"
                  title="网格视图"
                  onClick={() => layout(false)}
                >
                  <Grid2X2 />
                </button>
                <button
                  aria-pressed={list}
                  aria-label="列表视图"
                  title="列表视图"
                  onClick={() => layout(true)}
                >
                  <List />
                </button>
              </div>
            </div>
          </div>
        )}
        <Notice>{notice}</Notice>
        <section className={list && me ? 'ph-list' : 'ph-grid'} aria-label={me ? filters[tab] : '示例项目'}>
          {items.map((p) => {
            const sampleDetail = me ? undefined : sampleList.find((s) => s.id === p.id) ?? example
            const href = me ? '#project/' + p.id : p.id === 'sample-travel' ? '#sample/travel' : '#sample'
            return (
              <article className="ph-card" key={p.id}>
                <a href={href} onClick={(e) => open(e, p)} title={p.title}>
                  {(!list || !me) && <Cover key={p.version} item={p} example={sampleDetail} />}
                  <span className="ph-info">
                    <span className="ph-device" title={kinds[p.kind]} aria-label={kinds[p.kind]}>
                      <DeviceIcon kind={p.kind} />
                    </span>
                    <strong className="truncate">{p.title}</strong>
                    {me && <span className={'ph-status ' + p.status}>{statuses[p.status]}</span>}
                    <small className="ph-meta">
                      {me ? (
                        <>
                          {roles[p.role]}
                          <i />v{p.version}
                          <i />
                          {relative(p.updatedAt)}
                        </>
                      ) : (
                        sampleDetail?.design.pages.length + ' 个画板'
                      )}
                    </small>
                  </span>
                </a>
                {me && (
                  <div className="ph-card-actions">
                    <button
                      title={p.archived ? '取消归档' : '归档项目'}
                      aria-label={(p.archived ? '取消归档 ' : '归档 ') + p.title}
                      disabled={!!busy}
                      className="icon ph-archive"
                      onClick={() => file(p)}
                    >
                      {p.archived ? <ArchiveRestore /> : <Archive />}
                    </button>
                    {p.role === 'owner' && (
                      <button
                        title="删除项目"
                        aria-label={'删除 ' + p.title}
                        disabled={!!busy}
                        className="icon ph-delete"
                        onClick={() => setDeleting(p)}
                      >
                        <Trash2 />
                      </button>
                    )}
                  </div>
                )}
              </article>
            )
          })}
        </section>
        {me && !items.length && (
          <div className="ph-empty">
            {query ? <SearchX /> : <FolderOpen />}
            <h2>
              {query ? '没有找到匹配的项目' : tab === 'all' ? '还没有项目' : '暂无' + filters[tab] + '项目'}
            </h2>
            {query ? (
              <button className="soft" onClick={() => search('')}>
                清空搜索
              </button>
            ) : tab !== 'all' ? (
              <button className="soft" onClick={() => change('all')}>
                全部项目
              </button>
            ) : (
              <span>通过「新建项目」开始设计，或导入已有项目。</span>
            )}
          </div>
        )}
      </main>
      {last && (
        <div className="ph-undo" role="status">
          {last.archived ? '已归档' : '已移回项目列表'}
          <button disabled={!!busy} onClick={() => file(last, true)}>
            撤销
          </button>
          <button aria-label="关闭提示" onClick={() => setLast(undefined)}>
            <X />
          </button>
        </div>
      )}
      {deleting && (
        <Modal title="删除项目" close={() => setDeleting(undefined)}>
          <div className="stack">
            <p className="muted">
              永久删除「<b>{deleting.title}</b>」后，需求文档、交互原型、历史版本、讨论批注与只读外链将被彻底清除且无法恢复。
            </p>
            <div className="row" style={{ justifyContent: 'flex-end' }}>
              <button type="button" className="soft" disabled={!!busy} onClick={() => setDeleting(undefined)}>
                取消
              </button>
              <button type="button" className="danger" disabled={!!busy} onClick={() => void confirmDelete()}>
                {busy === deleting.id ? '删除中…' : '永久删除'}
              </button>
            </div>
          </div>
        </Modal>
      )}
      {panel && me && (
        <Modal title={panel === 'account' ? '我的账号' : '修改密码'} close={() => show(undefined)}>
          {panel === 'password' ? (
            <Password
              done={() => {
                show(undefined)
                window.dispatchEvent(new Event('forma:reauth'))
              }}
            />
          ) : (
            <div className="stack">
              <div className="row">
                <Avatar name={me.name} />
                <b>{me.name}</b>
              </div>
              <button className="soft" onClick={() => show('password')}>
                <KeyRound />
                修改密码
              </button>
              <button className="soft danger" onClick={logout}>
                <LogOut />
                退出登录
              </button>
            </div>
          )}
        </Modal>
      )}
    </div>
  )
}
