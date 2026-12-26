import { edition } from '@edition'
import { primarySample } from './primarySample'
import type { PrimarySample } from './edition'
import { collectFiles, downloadMarkdown } from './assets'
import { equalDesign } from './canvasMerge'
import { Workflow } from './Workflow'
import { useEffect, useState } from 'react'
import { diffLines } from 'diff'
import {
  History,
  ClipboardCheck,
  Check,
  GitCompare,
  ArrowRight,
  Download,
  FileCode2,
  FileText,
  CheckCircle2,
  CircleDashed,
  MessagesSquare,
  Activity,
  PackageCheck,
  UsersRound,
} from 'lucide-react'
import {
  api,
  download,
  time,
  message,
  statuses,
  type Thread,
  type Version,
  type Log,
  type Detail,
  type Status,
} from './core'
import { Avatar, ConfirmAction, Modal, Notice } from './ui'
import { Article } from './Document'
import { mergeDraft, exportData } from './revisions'
import { Prototype } from './Prototype'
import { GuideComparison } from './GuideComparison'
import { figmaURL, guideSummary, guideChange } from './designGuide'
import './handoff.css'

export async function exportProject(d: Detail, dirty = false) {
  const files = await collectFiles(d)
  const data = JSON.stringify({ ...exportData(d, dirty), files })
  if (
    new Blob([data]).size > 8 * 1024 * 1024 &&
    !confirm('导出文件超过 8 MiB。可以在本地保存，但无法整包导入。继续下载？')
  )
    return
  download(d.title + (dirty ? '-draft' : '-v' + d.version) + '.json', data)
}
type SampleReview = {
  reviews: NonNullable<PrimarySample['reviews']>
  threads: Thread[]
  inspect: (thread: Thread) => void
}
function ReviewPreview({ reviews, threads, inspect }: SampleReview) {
  return (
    <section className="wf-panel" aria-label="示例评审讨论">
      <div className="wf-line">
        <h3>
          <UsersRound size={17} />
          角色评审
        </h3>
        <small>示例讨论</small>
      </div>
      <div className="wf-tasks">
        {reviews.map(({ role, name, topic }, index) => {
          const thread = threads.find((t) => t.messages[0]?.author === name)
          if (!thread) return null
          return (
            <div className="wf-task" key={role}>
              <div className="wf-heading">
                <h4>{role}</h4>
                <span className="wf-index">0{index + 1}</span>
              </div>
              <b className="sample-topic">{topic}</b>
              <p className="wf-note">{thread.messages[0].body}</p>
              <div className="wf-footer">
                <div className="wf-person">
                  <Avatar name={name} illustrated />
                  <b>{name}</b>
                  {thread.messages[0].ai && <small className="ai-badge">AI</small>}
                </div>
                <div className="wf-buttons">
                  <button className="plain" onClick={() => inspect(thread)}>
                    {thread.resolved ? (
                      <>
                        <CheckCircle2 />
                        已解决
                      </>
                    ) : (
                      <>
                        查看问题
                        <ArrowRight />
                      </>
                    )}
                  </button>
                </div>
              </div>
            </div>
          )
        })}
      </div>
      <p className="wf-help">保存为私有项目后，可分配评审人。每次提交新版本，都需要他们重新确认。</p>
    </section>
  )
}
type Props = {
  onGuide: () => void
  preview?: SampleReview
  d: Detail
  demo: boolean
  shared: boolean
  dirty: boolean
  open: number
  canEdit: boolean
  discuss: () => void
  save?: () => void
  transition: (status: Status) => Promise<void>
  restore: (v: Detail) => void
}
export function Delivery({
  onGuide,
  preview,
  d,
  demo,
  shared,
  dirty,
  open,
  canEdit,
  discuss,
  save,
  transition,
  restore,
}: Props) {
  const [exporting, setExporting] = useState(false)
  const [blocked, setBlocked] = useState(!demo && !shared)
  const [history, setHistory] = useState<Version[]>([])
  const [logs, setLogs] = useState<Log[]>([])
  const [events, showEvents] = useState(false)
  const [error, setError] = useState('')
  const [compare, setCompare] = useState<Detail>()
  const [busy, set] = useState(false)
  const path = '/projects/' + d.id
  useEffect(() => {
    if (shared) return
    if (demo) {
      setHistory([
        {
          version: d.version,
          author: d.author,
          summary: d.id === primarySample.detail.id ? primarySample.summary : '旅行流程演示',
          title: d.title,
          createdAt: d.updatedAt,
        },
      ])
      return
    }
    Promise.all([api<Version[]>(path + '/versions'), api<Log[]>(path + '/events')])
      .then(([v, l]) => {
        setHistory(v)
        setLogs(l)
      })
      .catch((e) => setError(message(e)))
  }, [d.version, d.status, open, events])
  async function act(task: () => Promise<void>) {
    setError('')
    set(true)
    try {
      await task()
    } catch (e) {
      setError(message(e))
    } finally {
      set(false)
    }
  }
  const canExportShow = canEdit && !shared
  async function exportShow() {
    if (!canExportShow || exporting) return
    setExporting(true)
    try {
      const options = !demo ? await edition.prepareOfflineExport?.(d.id) : undefined
      const { downloadShow } = await import('./offline/export')
      await downloadShow(d, dirty, options?.overlay)
    } finally {
      setExporting(false)
    }
  }
  const allowed = canEdit && !dirty && !busy
  const review = d.status === 'review'
  const approved = d.status === 'approved'
  const step = dirty ? 0 : approved ? 2 : review ? 1 : 0
  return (
    <section className="delivery handoff">
      <div className="handoff-inner">
        <header className="handoff-heading">
          <div>
            <p>{d.title}</p>
            <h1>
              {dirty ? '未保存草稿' : 'v' + d.version} {shared ? '交付概览' : '评审流转'}
            </h1>
          </div>
          <div className="actions">
            {!shared && dirty && canEdit && (
              <button className="primary" disabled={!save || busy} onClick={save}>
                {demo ? '登录并保存' : '保存版本'}
              </button>
            )}
            {!shared && !dirty && !approved && canEdit && (
              <>
                {review && (
                  <button className="soft" disabled={!allowed} onClick={() => act(() => transition('draft'))}>
                    退回草稿
                  </button>
                )}
                {(!review || d.role === 'owner') && (
                  <button
                    disabled={!allowed || (review && (open > 0 || blocked))}
                    className="primary"
                    onClick={() => {
                      if (
                        !review ||
                        confirm('确定把 v' + d.version + ' 交给研发？之后的修改会保存在新版本。')
                      )
                        act(() => transition(review ? 'approved' : 'review'))
                    }}
                  >
                    {review ? (
                      <>
                        <PackageCheck />
                        确认交付
                      </>
                    ) : (
                      <>
                        提交评审
                        <ArrowRight />
                      </>
                    )}
                  </button>
                )}
              </>
            )}
          </div>
        </header>
        <ol className="handoff-steps" aria-label="交付进度">
          {['草稿', '角色评审', '已确认'].map((label, i) => (
            <li
              key={label}
              aria-current={step === i ? 'step' : undefined}
              className={i < step ? 'complete-step' : ''}
            >
              <span>{i < step || (i === 2 && step === 2) ? <Check size={15} /> : i + 1}</span>
              {label}
            </li>
          ))}
        </ol>
        <Notice>{error}</Notice>
        <div className={'handoff-body' + (shared || (demo && !preview) ? ' single' : '')}>
          {!shared && demo && preview && <ReviewPreview {...preview} />}
          {!shared && !demo && <Workflow d={d} dirty={dirty} onBlocked={setBlocked} />}
          <aside className="handoff-aside">
            <section className="handoff-box">
              <h2>
                <ClipboardCheck size={18} aria-hidden />
                交付检查
              </h2>
              <div className="handoff-guide">
                <span>{guideSummary(d.design.guide)}</span>
                {d.design.guide?.kind === 'figma' && (
                  <a href={figmaURL(d.design.guide)} target="_blank" rel="noopener noreferrer">
                    打开 Figma ↗
                  </a>
                )}
                {!shared && (
                  <button className="plain" onClick={onGuide} aria-haspopup="dialog">
                    {canEdit ? '选择设计稿' : '查看设计稿'}
                  </button>
                )}
              </div>
              <div className="checks" role="list" aria-label="交付检查项">
                {[
                  [!!d.document.trim(), d.document.trim() ? '已附需求文档' : '缺少需求正文'],
                  [
                    d.design.pages.every((p) => p.elements.length > 0),
                    d.design.pages.length +
                      ' 个设计画板' +
                      (d.design.pages.some((p) => !p.elements.length) ? '，有空白页' : ''),
                  ],
                  ...(shared ? [] : [[!open, open ? open + ' 条讨论待处理' : '没有待处理讨论']]),
                ].map(([done, title], i) => (
                  <div className="row" key={i} role="listitem">
                    {done ? <CheckCircle2 className="success" /> : <CircleDashed className="warn" />}
                    <span>{title}</span>
                    {i === 2 && (
                      <button className="plain" onClick={discuss}>
                        <MessagesSquare />
                        查看讨论
                      </button>
                    )}
                  </div>
                ))}
              </div>
              {!shared && (
                <p className="muted">
                  {dirty
                    ? '请先保存当前更改，再提交评审或确认交付。'
                    : approved
                      ? '已确认的版本可以导出。新的修改将另存为草稿。'
                      : review
                        ? '完成指定评审并解决所有讨论后，负责人可确认这一版。'
                        : '保存的需求文档和设计稿将作为同一版本提交评审。'}
                </p>
              )}
              <div className="handoff-exports">
                <button className="soft" onClick={() => act(() => exportProject(d, dirty))}>
                  <Download />
                  {dirty ? '导出草稿' : '导出项目'}
                </button>
                <button className="soft" onClick={() => act(() => downloadMarkdown(d))}>
                  <FileText />
                  Markdown
                </button>
                {canExportShow && (
                  <button
                    className="soft"
                    disabled={busy}
                    title="下载可离线打开的交互演示，不调用业务接口"
                    onClick={() => act(exportShow)}
                  >
                    <FileCode2 />
                    {exporting ? '正在打包图片…' : '导出交互 HTML'}
                  </button>
                )}
              </div>
              {canExportShow && (
                <p className="muted export-note">
                  HTML 包含 Forma 画板、图片、动效和交互变量。可离线演示，不调用业务接口，下载后无法撤回。
                  {d.design.guide?.kind === 'figma' && '外部 Figma 稿和链接不会打包。'}
                </p>
              )}
            </section>
            {shared ? (
              <small>固定版本的只读副本，不包含项目讨论或历史版本。</small>
            ) : (
              <section className="handoff-box handoff-log">
                <div className="row history-head" role="group" aria-label="历史记录">
                  <button aria-pressed={!events} onClick={() => showEvents(false)}>
                    <History />
                    版本历史
                  </button>
                  <button aria-pressed={events} onClick={() => showEvents(true)}>
                    <Activity />
                    活动记录
                  </button>
                </div>
                {events && (
                  <div className="list">
                    {logs.length ? (
                      logs.map((log, i) => (
                        <div className="row" key={i}>
                          <b>
                            {log.author}
                            {log.ai ? ' (AI)' : ''}
                          </b>
                          <span className="fill">{log.action}</span>
                          <small>{time(log.createdAt)}</small>
                        </div>
                      ))
                    ) : (
                      <small>暂无活动记录</small>
                    )}
                  </div>
                )}
                {!events && (
                  <div className="list versions">
                    {history.map((v) => (
                      <div key={v.version} className="row">
                        <b>v{v.version}</b>
                        <div className="fill">
                          <b>{v.summary}</b>
                          <small>
                            {v.author}
                            {v.ai ? ' (AI)' : ''}　{time(v.createdAt)}
                          </small>
                        </div>
                        {v.status === 'approved' && <span className="badge approved">已确认</span>}
                        {v.version === d.version && !dirty ? (
                          <span className="badge">当前</span>
                        ) : (
                          <button
                            className="soft"
                            disabled={busy}
                            onClick={() =>
                              act(async () =>
                                setCompare(demo ? d : await api<Detail>(path + '/versions/' + v.version)),
                              )
                            }
                          >
                            <GitCompare />
                            查看
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </section>
            )}
          </aside>
        </div>
        {compare && (
          <ReviewModal
            past={compare}
            now={d}
            close={() => setCompare(undefined)}
            restore={
              allowed
                ? () => {
                    restore(compare)
                    setCompare(undefined)
                  }
                : undefined
            }
          />
        )}
      </div>
    </section>
  )
}
type ReviewProps = {
  past: Detail
  now: Detail
  comparePage?: string
  restore?: () => void
  thread?: Thread
  number?: number
}
export function ReviewModal({ close, ...props }: ReviewProps & { close: () => void }) {
  return (
    <Modal title={'v' + props.past.version + '　' + props.past.title} close={close} wide>
      <ReviewBody {...props} />
    </Modal>
  )
}
function ReviewBody({ past, now, restore, thread, number, comparePage }: ReviewProps) {
  const [exportError, setExportError] = useState('')
  const a = thread?.anchor
  const pins =
    a?.type === 'page' && thread
      ? [{ id: thread.id, pageId: a.pageId!, x: a.x!, y: a.y!, number: number ?? 1 }]
      : []
  const [tab, switchTab] = useState(comparePage ? 3 : a?.type === 'page' ? 2 : a?.type === 'document' ? 1 : 0)
  const tabs = comparePage
    ? (['画面对照', '演示原型', '变更记录'] as const)
    : (['与当前比较', '查看文档', '演示画板'] as const)
  const order = comparePage ? [3, 2, 0] : [0, 1, 2]
  const pageIDs = new Set([...past.design.pages, ...now.design.pages].map((p) => p.id))
  const changes = Array.from(pageIDs)
    .map((id) => {
      const a = past.design.pages.find((p) => p.id === id)
      const b = now.design.pages.find((p) => p.id === id)
      const type = !a ? '新增' : !b ? '移除' : equalDesign(a, b) ? '' : '修改'
      return type && type + '页面「' + (b ?? a)?.name + '」'
    })
    .filter(Boolean)
  const basis = guideChange(past.design.guide, now.design.guide)
  if (basis) changes.push(basis)
  for (const [field, label] of [
    ['groups', '选择组'],
    ['variables', '变量'],
    ['machines', '状态机'],
  ] as const) {
    const before = past.design[field] ?? []
    const after = now.design[field] ?? []
    if (equalDesign(before, after)) continue
    const names = new Map([...before, ...after].map((v) => [v.id, v.name]))
    const modified = [...names.keys()].filter(
      (id) =>
        !equalDesign(
          before.find((v) => v.id === id),
          after.find((v) => v.id === id),
        ),
    )
    changes.push(
      modified.length
        ? '更改' +
            label +
            '「' +
            modified
              .slice(0, 4)
              .map((id) => names.get(id))
              .join('、') +
            '」' +
            (modified.length > 4 ? '等 ' + modified.length + ' 项' : '')
        : '调整' + label + '顺序',
    )
  }
  const diffs =
    tab === 0 ? diffLines(past.document, now.document, { timeout: 200, maxEditLength: 3000 }) : undefined
  return (
    <div className="stack">
      <div className="seg">
        {tabs.map((t, i) => (
          <button key={t} className={tab === order[i] ? 'on' : ''} onClick={() => switchTab(order[i])}>
            {t}
          </button>
        ))}
      </div>
      {thread && (
        <div className="history-quote">
          {a?.quote && <p>「{a.quote}」</p>}
          {thread.messages[0].author} 提问　{thread.messages[0].body}
        </div>
      )}
      {tab === 3 && comparePage ? (
        <GuideComparison past={past} now={now} initialPage={comparePage} />
      ) : tab === 0 ? (
        <>
          <p className="muted">
            {changes.join('，') || '画板内容相同'}
            {past.title !== now.title ? '，已更改项目名称' : ''}
          </p>
          <div className="diff">
            {diffs
              ? diffs.map((part, i) => (
                  <div key={i} className={part.added ? 'added' : part.removed ? 'removed' : ''}>
                    {part.added ? '+ ' : part.removed ? '− ' : ''}
                    {part.value}
                  </div>
                ))
              : '文档差异过大，请下载后比较。'}
          </div>
        </>
      ) : tab === 1 ? (
        <div className="preview">
          <Article value={past.document} />
        </div>
      ) : (
        <div className="history-prototype">
          <Prototype
            design={past.design}
            canEdit={false}
            canComment={false}
            pins={pins}
            activePin={thread?.id}
            onPin={() => {}}
            onAddPin={() => {}}
            onImmersive={() => {}}
          />
        </div>
      )}
      <Notice>{exportError}</Notice>
      {!comparePage && (
        <div className="actions">
          <span className={'badge ' + past.status}>{statuses[past.status]}</span>
          <button
            className="soft"
            onClick={() => {
              setExportError('')
              exportProject(past).catch((e) => setExportError(message(e)))
            }}
          >
            <Download />
            导出此版本
          </button>
          {restore && (
            <ConfirmAction
              danger={false}
              label="恢复为新草稿"
              question={'将 v' + past.version + ' 恢复为所有编辑成员的共享草稿？'}
              confirm="恢复草稿"
              onConfirm={restore}
            />
          )}
        </div>
      )}
    </div>
  )
}

const labels = { title: '项目名称', document: '需求文档', design: '设计画板' }
export function Reconcile({
  base,
  local,
  remote,
  accept,
}: {
  base: Detail
  local: Detail
  remote: Detail
  accept: (d: Detail) => void
}) {
  const [comparing, compare] = useState(false)
  const [exportError, setExportError] = useState('')
  const [choices, choose] = useState<Partial<Record<keyof typeof labels, 'local' | 'remote'>>>({})
  if (comparing)
    return (
      <div className="stack">
        <div className="row start">
          <button type="button" autoFocus className="soft" onClick={() => compare(false)}>
            返回合并选择
          </button>
          <b>服务器 v{remote.version}</b>
        </div>
        <ReviewBody past={remote} now={local} />
      </div>
    )
  const { conflicts } = mergeDraft(base, local, remote)
  const merged = mergeDraft(base, local, remote, choices)
  return (
    <div className="stack">
      <p className="muted">
        服务器当前版本为 v{remote.version}。单方修改会自动保留。
        {conflicts.length
          ? '双方都改动的内容请逐项选择，未选中的改动会被舍弃。'
          : '合并后可以检查草稿，再手动保存。'}
      </p>
      <div className="actions start">
        <button className="soft" onClick={() => compare(true)}>
          查看差异
        </button>
        <button
          className="soft"
          onClick={() => {
            setExportError('')
            exportProject(local, true).catch((e) => setExportError(message(e)))
          }}
        >
          <Download />
          导出本地草稿
        </button>
      </div>
      <Notice>{exportError}</Notice>
      {conflicts.map((key) => (
        <div className="row" key={key}>
          <b>{labels[key]}</b>
          <div className="seg">
            {(['local', 'remote'] as const).map((c) => (
              <button
                key={c}
                className={choices[key] === c ? 'on' : ''}
                onClick={() => choose({ ...choices, [key]: c })}
              >
                {c === 'local' ? '保留本地' : '使用服务器'}
              </button>
            ))}
          </div>
        </div>
      ))}
      <button className="primary" disabled={!!merged.conflicts.length} onClick={() => accept(merged.result)}>
        合并并检查草稿
      </button>
      <ConfirmAction
        label="放弃本地修改"
        question={'放弃本地修改并载入服务器 v' + remote.version + '？'}
        confirm="放弃修改"
        onConfirm={() => accept(remote)}
      />
    </div>
  )
}
