import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from 'react'
import {
  CheckCircle2,
  ChevronDown,
  CircleDashed,
  ClipboardCheck,
  History,
  MessageSquareWarning,
  Plus,
  RefreshCw,
  UserRoundX,
  UsersRound,
} from 'lucide-react'
import { api, message, roles, time, type Detail, type Member } from './core'
import { Avatar, Modal, Notice } from './ui'
import './workflow.css'

const disciplines = { design: '设计', dev: '研发', qa: '测试' }
const outcomes = { pending: '待评审', accepted: '已通过', changes: '要求修改', stale: '待改派' }
const outcomeIcons = {
  pending: CircleDashed,
  accepted: CheckCircle2,
  changes: MessageSquareWarning,
  stale: UserRoundX,
}
type Discipline = keyof typeof disciplines
type State = keyof typeof outcomes
type Task = {
  id: string
  role: Discipline
  userId: string
  name: string
  state: State
  reason: string
  mine: boolean
  updatedAt: string
}
type Entry = {
  id: string
  version: number
  round: number
  actor: string
  ai: boolean
  action: string
  reason: string
  createdAt: string
}
type Board = {
  version: number
  status: Detail['status']
  round: number
  tasks: Task[]
  history: Entry[]
  more: boolean
}
type InboxTask = Pick<Task, 'role' | 'state' | 'id' | 'name'> & {
  projectId: string
  title: string
  version: number
  createdAt: string
}
type Edit = { kind: 'assign' } | { kind: 'manage' | 'decision'; task: Task }
const refreshEvent = 'forma:reviews'

function useRefresh(load: () => void) {
  useEffect(() => {
    load()
    const refresh = () => {
      if (!document.hidden) load()
    }
    const timer = window.setInterval(refresh, 12000)
    window.addEventListener(refreshEvent, refresh)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener(refreshEvent, refresh)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [load])
}

export function ReviewInbox({
  open,
  hideEmpty = false,
}: {
  open: (projectId: string) => void
  hideEmpty?: boolean
}) {
  const [items, setItems] = useState<InboxTask[]>()
  const [expanded, expand] = useState(false)
  const inboxRef = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const panelId = useId()
  const [error, warn] = useState('')
  const serial = useRef(0)
  const refresh = useCallback(async () => {
    const n = ++serial.current
    try {
      const inbox = await api<InboxTask[]>('/reviews/inbox')
      if (n === serial.current) {
        setItems(inbox)
        if (hideEmpty && !inbox.length) expand(false)
        warn('')
      }
    } catch (e) {
      if (n === serial.current) {
        setItems(undefined)
        warn(message(e))
      }
    }
  }, [hideEmpty])
  useRefresh(refresh)
  useEffect(() => {
    if (!expanded) return
    function outside(e: Event) {
      if (inboxRef.current && !e.composedPath().includes(inboxRef.current)) expand(false)
    }
    function escape(e: KeyboardEvent) {
      if (e.key !== 'Escape' || e.isComposing || e.defaultPrevented) return
      // Only dismiss the inbox. Leave the sidebar and canvas mode unchanged.
      e.preventDefault()
      e.stopPropagation()
      expand(false)
      trigger.current?.focus({ preventScroll: true })
    }
    document.addEventListener('pointerdown', outside, true)
    document.addEventListener('focusin', outside, true)
    document.addEventListener('keydown', escape, true)
    window.addEventListener('blur', outside)
    return () => {
      document.removeEventListener('pointerdown', outside, true)
      document.removeEventListener('focusin', outside, true)
      document.removeEventListener('keydown', escape, true)
      window.removeEventListener('blur', outside)
    }
  }, [expanded])
  if (hideEmpty && !items?.length && !error) return null
  return (
    <div className="wf-inbox" ref={inboxRef}>
      <button
        type="button"
        ref={trigger}
        className="wf-inbox-trigger"
        aria-expanded={expanded}
        aria-controls={expanded ? panelId : undefined}
        onClick={() => {
          expand(!expanded)
          if (!expanded) void refresh()
        }}
      >
        <ClipboardCheck />
        评审待办
        {!!items?.length && <b>{items.length}</b>}
        <ChevronDown />
      </button>
      {expanded && (
        <div className="wf-inbox-items" id={panelId}>
          {error ? (
            <button className="plain" onClick={refresh}>
              重新加载
            </button>
          ) : !items ? (
            <small>正在读取…</small>
          ) : !items.length ? (
            <small>暂无待处理的评审</small>
          ) : (
            items.map((i) => (
              <button
                type="button"
                key={i.id}
                onClick={() => {
                  expand(false)
                  open(i.projectId)
                }}
                title={i.title}
              >
                <strong>{i.title}</strong>
                <small>
                  v{i.version}　{disciplines[i.role]}
                  {outcomes[i.state]}
                </small>
              </button>
            ))
          )}
        </div>
      )}
    </div>
  )
}

function ReviewEditor({
  edit,
  path,
  version,
  tasks,
  close,
}: {
  edit: Edit
  path: string
  version: number
  tasks: Task[]
  close: () => void
}) {
  const task = edit.kind === 'assign' ? undefined : edit.task
  const decision = edit.kind === 'decision'
  const [role, setRole] = useState<Discipline>(task?.role ?? 'design')
  const [action, setAction] = useState<'accepted' | 'changes' | 'remove' | 'reassign'>(
    decision ? 'accepted' : 'reassign',
  )
  const [members, setMembers] = useState<Member[]>()
  const [userId, setUser] = useState('')
  const [reason, write] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, warn] = useState('')
  const needsMember = !decision && action !== 'remove'
  const requiresReason = edit.kind !== 'assign' && action !== 'accepted'
  useEffect(() => {
    if (decision) return
    let live = true
    api<Member[]>(path + '/members')
      .then((list) => {
        if (live) setMembers(list.filter((m) => m.role !== 'owner'))
      })
      .catch((e) => {
        if (live) warn(message(e))
      })
    return () => {
      live = false
    }
  }, [decision, path])
  const available = members?.filter(
    (m) =>
      !tasks.some((t) => t.role === role && t.userId === m.id && !(t.id === task?.id && t.state === 'stale')),
  )
  const enabled =
    !loading &&
    (!needsMember || !!available?.some((m) => m.id === userId)) &&
    (!requiresReason || !!reason.trim())
  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!enabled) return
    setLoading(true)
    warn('')
    try {
      const endpoint = path + '/reviews'
      const baseVersion = version
      if (!task) await api(endpoint, { baseVersion, role, userId })
      else if (decision)
        await api(endpoint + '/' + task.id + '/decision', { baseVersion, decision: action, reason })
      else
        await api(endpoint + '/' + task.id + '/manage', {
          baseVersion,
          action,
          ...(action === 'reassign' ? { userId } : {}),
          reason,
        })
      window.dispatchEvent(new Event(refreshEvent))
      close()
    } catch (e) {
      warn(message(e))
      window.dispatchEvent(new Event(refreshEvent))
    } finally {
      setLoading(false)
    }
  }
  return (
    <Modal
      title={decision ? '提交评审结论' : task ? '调整评审人' : '指定评审人'}
      close={() => {
        if (!loading) close()
      }}
    >
      <form className="stack wf-form" onSubmit={submit}>
        {task ? (
          <div className="wf-person">
            <Avatar name={task.name} />
            <strong>{task.name}</strong>
            <small>
              v{version}　{disciplines[role]}评审
            </small>
          </div>
        ) : (
          <label>
            评审职责
            <select
              value={role}
              onChange={(e) => {
                setRole(e.target.value as Discipline)
                setUser('')
              }}
            >
              {Object.entries(disciplines).map(([key, title]) => (
                <option key={key} value={key}>
                  {title}
                </option>
              ))}
            </select>
          </label>
        )}
        {decision ? (
          <div className="seg">
            <button
              type="button"
              aria-pressed={action === 'accepted'}
              className={action === 'accepted' ? 'on' : ''}
              onClick={() => setAction('accepted')}
            >
              通过
            </button>
            <button
              type="button"
              aria-pressed={action === 'changes'}
              className={action === 'changes' ? 'on' : ''}
              onClick={() => setAction('changes')}
            >
              要求修改
            </button>
          </div>
        ) : (
          task && (
            <div className="seg">
              <button
                type="button"
                aria-pressed={action === 'reassign'}
                className={action === 'reassign' ? 'on' : ''}
                onClick={() => setAction('reassign')}
              >
                改派
              </button>
              <button
                type="button"
                aria-pressed={action === 'remove'}
                className={action === 'remove' ? 'on' : ''}
                onClick={() => setAction('remove')}
              >
                移除
              </button>
            </div>
          )
        )}
        {needsMember && (
          <>
            <label>
              项目成员
              <select
                value={userId}
                required
                disabled={!available?.length}
                onChange={(e) => setUser(e.target.value)}
              >
                <option value="">
                  {!members ? '正在读取…' : available?.length ? '选择评审人' : '暂无可选成员'}
                </option>
                {available?.map((m) => (
                  <option value={m.id} key={m.id}>
                    {m.name}（{roles[m.role]}）
                  </option>
                ))}
              </select>
            </label>
            <p className="muted">
              {members && !members.length
                ? '请先在「分享」中添加其他项目成员。'
                : !available?.length && members
                  ? '已有相同职责的成员不可重复指定。'
                  : '指定成员只能为自己的任务提交结论，不会获得额外的文档或原型编辑权限。'}
            </p>
          </>
        )}
        {task && (
          <label>
            {decision ? (action === 'changes' ? '修改原因' : '评审意见（可选）') : '调整原因'}
            <textarea
              value={reason}
              onChange={(e) => write(e.target.value)}
              required={requiresReason}
              rows={4}
              maxLength={2000}
              placeholder={decision ? '记录检查结果或具体的修改建议' : '请说明调整评审安排的原因'}
            />
          </label>
        )}
        {task && (
          <p className="muted">
            {decision
              ? '提交后会保留本轮结论。需要再次评审时，请通知负责人退回草稿或保存新版本。'
              : action === 'remove'
                ? '移除后，此项评审将不再阻止交付，历史记录会保留。'
                : '改派后，新评审人需重新提交结论。'}
          </p>
        )}
        <Notice>{error}</Notice>
        <div className="actions">
          <button type="button" disabled={loading} onClick={close}>
            取消
          </button>
          <button
            type="submit"
            className={action === 'remove' ? 'soft danger' : 'primary'}
            disabled={!enabled}
          >
            {loading
              ? '正在提交…'
              : !task
                ? '指定评审人'
                : decision
                  ? action === 'accepted'
                    ? '确认通过'
                    : '提交修改要求'
                  : action === 'remove'
                    ? '确认移除'
                    : '确认改派'}
          </button>
        </div>
      </form>
    </Modal>
  )
}

function Timeline({ board, path }: { board: Board; path: string }) {
  const [older, setOlder] = useState<Entry[]>([])
  const [more, setMore] = useState<boolean>()
  const [error, warn] = useState('')
  const [busy, setBusy] = useState(false)
  // A live refresh may prepend to the first page while older pages are open.
  // Keep the original first page and deduplicate the overlapping IDs.
  const known = new Set(board.history.map((e) => e.id))
  const entries = [...board.history, ...older.filter((e) => !known.has(e.id))]
  async function load() {
    if (busy || !entries.length) return
    setBusy(true)
    warn('')
    try {
      const b = await api<Board>(path + '/reviews?before=' + entries.at(-1)!.id)
      setOlder([...entries, ...b.history])
      setMore(b.more)
    } catch (e) {
      warn(message(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <details className="wf-timeline">
      <summary>
        <History size={15} />
        评审记录
        <ChevronDown size={15} />
      </summary>
      <ol>
        {entries.map((item) => (
          <li key={item.id}>
            <small>
              v{item.version}　第 {item.round} 轮　
              <time dateTime={item.createdAt}>{time(item.createdAt)}</time>
            </small>
            <p>
              <strong>
                {item.actor}
                {item.ai ? ' (AI)' : ''}
              </strong>
              　{item.action}
            </p>
            {item.reason && <p className="wf-note">{item.reason}</p>}
          </li>
        ))}
      </ol>
      <Notice>{error}</Notice>
      {(more ?? board.more) && (
        <button disabled={busy} className="plain" onClick={load}>
          {busy ? '正在加载…' : '更早的记录'}
        </button>
      )}
    </details>
  )
}

export function Workflow({
  d,
  dirty,
  onBlocked,
}: {
  d: Detail
  dirty: boolean
  onBlocked?: (value: boolean) => void
}) {
  const path = '/projects/' + d.id
  const [board, show] = useState<Board>()
  const [error, warn] = useState('')
  const [edit, setEdit] = useState<Edit>()
  const serial = useRef(0)
  const load = useCallback(async () => {
    const n = ++serial.current
    try {
      const b = await api<Board>(path + '/reviews')
      if (n === serial.current) {
        show(b)
        warn('')
      }
    } catch (e) {
      if (n === serial.current) {
        show(undefined)
        warn(message(e))
      }
    }
  }, [path, d.version, d.status])
  useRefresh(load)
  useEffect(() => {
    setEdit(undefined)
  }, [path, d.version, d.status, d.role])
  const outdated = !board || board.version !== d.version || board.status !== d.status
  const pending = board?.tasks.filter((t) => t.state !== 'accepted').length ?? 0
  const blocked = outdated || pending > 0
  useEffect(() => {
    onBlocked?.(blocked)
  }, [blocked, onBlocked])
  const canAct = !dirty && !outdated && d.status !== 'approved'
  const manage = canAct && d.role === 'owner'
  const count = board?.tasks.length ?? 0
  const stale = board?.tasks.some((t) => t.state === 'stale')
  const changes = board?.tasks.some((t) => t.state === 'changes')
  return (
    <section className="wf-panel" aria-label="角色评审">
      <div className="wf-line">
        <h3>
          <UsersRound size={17} />
          角色评审
        </h3>
        {board && (
          <small>
            第 {board.round} 轮{count ? '　' + (count - pending) + '/' + count + ' 已通过' : ''}
          </small>
        )}
        <div className="wf-buttons">
          <button className="icon" title="刷新评审" onClick={load}>
            <RefreshCw />
          </button>
          {manage && (
            <button className="plain" onClick={() => setEdit({ kind: 'assign' })}>
              <Plus />
              指定评审人
            </button>
          )}
        </div>
      </div>
      <Notice>{error}</Notice>
      {board ? (
        <>
          <div className="wf-tasks">
            {board.tasks.map((t, index) => {
              const Icon = outcomeIcons[t.state]
              return (
                <div className="wf-task" key={t.id}>
                  <div className="wf-heading">
                    <h4>{disciplines[t.role]}</h4>
                    <span className="wf-index">{String(index + 1).padStart(2, '0')}</span>
                  </div>
                  <span
                    className={
                      'wf-state is-' +
                      t.state +
                      (t.state === 'accepted' && !dirty && !outdated ? ' stamped' : '')
                    }
                  >
                    <Icon size={14} />
                    {t.state === 'pending' && board.status === 'draft' ? '待提交' : outcomes[t.state]}
                    {t.state === 'accepted' && (dirty || outdated) && ' · v' + board.version}
                  </span>
                  {t.reason && <p className="wf-note">{t.reason}</p>}
                  <div className="wf-footer">
                    <div className="wf-person">
                      <Avatar name={t.name} />
                      <b>
                        {t.name}
                        {t.mine ? '（我）' : ''}
                      </b>
                    </div>
                    <div className="wf-buttons">
                      {canAct && t.mine && board.status === 'review' && t.state === 'pending' && (
                        <button className="primary" onClick={() => setEdit({ kind: 'decision', task: t })}>
                          提交结论
                        </button>
                      )}
                      {manage && (
                        <button className="plain" onClick={() => setEdit({ kind: 'manage', task: t })}>
                          调整
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              )
            })}
          </div>
          <p className={count ? 'wf-help' : 'wf-help wf-empty'}>
            {outdated
              ? '项目状态已变化，正在等待同步。'
              : dirty
                ? '评审针对已保存版本，请先保存或放弃草稿。'
                : !count
                  ? '此版本未指定评审人。'
                  : board.status === 'approved'
                    ? '此版本的评审已经结束。'
                    : stale
                      ? '有评审人已离开项目。请负责人改派或移除相应任务。'
                      : changes
                        ? '请根据意见修改并保存新版本，或退回草稿后重新提交评审。'
                        : board.status === 'draft'
                          ? '提交评审后，指定成员可在待办中查看任务。'
                          : pending
                            ? '所有指定评审均通过后，负责人才能确认交付。'
                            : '指定评审已全部通过。'}
          </p>
          {!!board.history.length && <Timeline board={board} path={path} />}
        </>
      ) : (
        !error && <small>正在读取评审安排…</small>
      )}
      {edit && board && canAct && (edit.kind === 'decision' || manage) && (
        <ReviewEditor
          key={d.version}
          edit={edit}
          version={d.version}
          path={path}
          tasks={board.tasks}
          close={() => setEdit(undefined)}
        />
      )}
    </section>
  )
}
