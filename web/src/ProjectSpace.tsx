import { useEffect, useRef, useState } from 'react'
import {
  Archive,
  ArchiveRestore,
  Monitor,
  Smartphone,
  TabletSmartphone,
  Plus,
  Search,
  Check,
} from 'lucide-react'
import { api, message, roles, relative, statuses, kinds, type Project } from './core'
import { Modal, Notice } from './ui'

const icons = { app: Smartphone, h5: TabletSmartphone, web: Monitor }
export function DeviceIcon({ kind }: { kind: Project['kind'] }) {
  const Icon = icons[kind]
  return <Icon size={16} />
}

type Props = {
  projects: Project[]
  current: Project
  demo: boolean
  open: (id: string) => void
  refresh: (items: Project[]) => void
  create: () => void
  close: () => void
}

const sections = ['项目', '我负责的', '评审中', '已归档']
export function ProjectSpace({ projects, current, demo, open, refresh, create, close }: Props) {
  const [tab, select] = useState(projects.find((p) => p.id === current.id)?.archived ? 3 : 0)
  const [filter, search] = useState('')
  const searchInput = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (matchMedia('(pointer: fine)').matches) searchInput.current?.focus()
  }, [])
  const [busy, working] = useState(false)
  const [error, warn] = useState('')
  const [notice, say] = useState('')
  const term = filter.trim().toLowerCase()
  const items = demo ? [current] : projects
  const list = items.filter((p) => {
    const title = p.id === current.id ? current.title : p.title
    if (term) return title.toLowerCase().includes(term)
    if (p.archived) return tab === 3
    return tab === 0 || (tab === 1 && p.role === 'owner') || (tab === 2 && p.status === 'review')
  })
  async function archive(item: Project) {
    if (busy || demo) return
    working(true)
    warn('')
    say('')
    try {
      await api('/projects/' + encodeURIComponent(item.id) + '/archive', { archived: !item.archived })
      refresh(await api<Project[]>('/projects'))
      say(item.archived ? '已移回项目列表' : '已为你归档，其他成员不受影响')
    } catch (e) {
      warn(message(e))
    } finally {
      working(false)
    }
  }
  return (
    <Modal title="项目空间" close={close}>
      <div className="project-switcher">
        <div className="row">
          <label className="search">
            <Search size={16} />
            <input
              ref={searchInput}
              type="search"
              aria-label="搜索项目"
              placeholder="搜索全部项目"
              value={filter}
              onChange={(e) => search(e.target.value)}
            />
          </label>
          <button className="primary" onClick={create}>
            <Plus />
            新建项目
          </button>
        </div>
        {term ? (
          <small>搜索结果 · {list.length}</small>
        ) : (
          <div className="space-tabs" role="group" aria-label="筛选项目">
            {sections.map((name, i) => (
              <button
                key={name}
                aria-pressed={tab === i}
                onClick={() => {
                  select(i)
                  say('')
                }}
              >
                {name}
              </button>
            ))}
          </div>
        )}
        <Notice>{error}</Notice>
        <div className="project-list">
          {list.map((p) => {
            const chosen = p.id === current.id
            const title = chosen ? current.title : p.title
            return (
              <div className="row space-row" key={p.id}>
                <button
                  className="project-entry"
                  aria-current={chosen ? 'page' : undefined}
                  title={title}
                  onClick={() => open(p.id)}
                >
                  <span className={'project-icon device-' + p.kind}>
                    <DeviceIcon kind={p.kind} />
                  </span>
                  <span className="space-project">
                    <span className="truncate">{title}</span>
                    <small>
                      {kinds[p.kind]} · {demo ? '示例项目' : roles[p.role]} · v{p.version}
                    </small>
                  </span>
                  {chosen && <Check aria-label="当前项目" />}
                  <small className="space-updated">{relative(p.updatedAt)}</small>
                  <span className={'badge ' + (p.archived ? 'archived' : p.status)}>
                    {p.archived ? '已归档' : statuses[p.status]}
                  </span>
                </button>
                {!demo && (
                  <button
                    className="icon"
                    title={p.archived ? '取消归档' : '归档项目'}
                    aria-label={(p.archived ? '取消归档 ' : '归档 ') + title}
                    disabled={busy}
                    onClick={() => archive(p)}
                  >
                    {p.archived ? <ArchiveRestore /> : <Archive />}
                  </button>
                )}
              </div>
            )
          })}
          {!list.length && (
            <p className="muted">
              {term
                ? '没有匹配的项目'
                : tab === 3
                  ? '暂无归档项目'
                  : tab === 2
                    ? '暂无评审中的项目'
                    : '暂无项目'}
            </p>
          )}
        </div>
        <small role="status">
          {notice ||
            (demo
              ? '登录后可创建私有项目，或接受团队邀请。'
              : '只显示你有权访问的项目。归档只影响你的项目列表。')}
        </small>
      </div>
    </Modal>
  )
}
