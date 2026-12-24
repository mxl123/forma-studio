import { useEffect, useRef, useState } from 'react'
import {
  ArrowUp,
  Check,
  CheckCircle2,
  FileText,
  MessagesSquare,
  MessageCircle,
  RotateCcw,
  X,
  Reply,
  Sparkles,
} from 'lucide-react'
import { type Anchor, type Detail, type Thread, relative, message } from './core'
import { Avatar, Notice } from './ui'

type Props = {
  demo: boolean
  d: Detail
  threads: Thread[]
  active?: string
  anchor?: Anchor
  choose: (t?: Thread) => void
  cancel: () => void
  close: () => void
  canEdit: boolean
  canComment: boolean
  send: (post: { anchor?: Anchor; body?: string; thread?: string; resolved?: boolean }) => Promise<void>
}
export function Threads({
  demo,
  d,
  threads,
  active,
  anchor,
  choose,
  cancel,
  close,
  canEdit,
  canComment,
  send,
}: Props) {
  const [filter, setFilter] = useState<'all' | 'open' | 'done'>('open')
  const [reply, setReply] = useState<Thread>()
  const [text, setText] = useState('')
  const [error, setError] = useState('')
  const [loading, set] = useState(false)
  const input = useRef<HTMLTextAreaElement>(null)
  const scroller = useRef<HTMLDivElement>(null)
  const list = threads.filter((t) => filter === 'all' || t.resolved === (filter === 'done'))
  const label = (a: Anchor) =>
    a.type === 'page'
      ? (d.design.pages.find((p) => p.id === a.pageId)?.name ?? '原页面已移除')
      : a.type === 'document'
        ? '需求文档'
        : '项目讨论'
  useEffect(() => {
    if (anchor) {
      setReply(undefined)
      input.current?.focus()
    }
  }, [anchor])
  useEffect(() => {
    if (!active) return
    const target = threads.find((t) => t.id === active)
    if (target && filter !== 'all') setFilter(target.resolved ? 'done' : 'open')
    requestAnimationFrame(() =>
      document.getElementById('thread-' + active)?.scrollIntoView({ block: 'nearest' }),
    )
  }, [active])
  useEffect(() => {
    if (reply && threads.find((t) => t.id === reply.id)?.resolved) setReply(undefined)
  }, [threads, reply])
  async function act(task: () => Promise<void>) {
    if (loading) return
    set(true)
    setError('')
    try {
      await task()
    } catch (e) {
      setError(message(e))
    } finally {
      set(false)
    }
  }
  function submit() {
    if (!text.trim()) return
    act(async () => {
      await send({
        body: text.trim(),
        anchor: reply ? undefined : (anchor ?? { type: 'project' }),
        thread: reply?.id,
      })
      setText('')
      setReply(undefined)
      cancel()
      setFilter('open')
      requestAnimationFrame(() => {
        if (reply) document.getElementById('thread-' + reply.id)?.scrollIntoView({ block: 'nearest' })
        else if (scroller.current) scroller.current.scrollTop = scroller.current.scrollHeight
      })
    })
  }
  return (
    <aside className="discussions panel">
      <div className="row panel-head">
        <h2>
          讨论 <span className="count">{threads.length}</span>
        </h2>
        <button className="icon" aria-label="收起讨论" onClick={close}>
          <X />
        </button>
      </div>
      <div className="filters" aria-label="筛选讨论" role="group">
        {(['all', 'open', 'done'] as const).map((v, i) => (
          <button
            key={v}
            aria-pressed={v === filter}
            className={v === filter ? 'on' : ''}
            onClick={() => {
              setFilter(v)
              choose(undefined)
            }}
          >
            {['全部', '待处理', '已解决'][i]}{' '}
            {v === 'open' && <span>{threads.filter((t) => !t.resolved).length}</span>}
          </button>
        ))}
      </div>
      <div className="thread-list" ref={scroller}>
        {!list.length && (
          <div className="empty">
            <MessagesSquare size={32} />
            <b>{filter === 'done' ? '暂无已解决讨论' : threads.length ? '讨论都已处理' : '还没有讨论'}</b>
            {canComment && filter !== 'done' && <small>在画布上添加定位批注，或在需求文档中选中文字。</small>}
          </div>
        )}
        {list.map((t) => {
          const ai = t.messages[0].ai
          return (
            <article
              key={t.id}
              id={'thread-' + t.id}
              className={'thread' + (active === t.id ? ' focused' : '')}
              onClick={() => choose(t)}
            >
              <div className="row">
                <button
                  className="tag"
                  title="定位批注"
                  onClick={(e) => {
                    e.stopPropagation()
                    choose(t)
                  }}
                >
                  {t.anchor.type === 'page' ? (
                    <span className="index">{threads.indexOf(t) + 1}</span>
                  ) : t.anchor.type === 'document' ? (
                    <FileText size={14} />
                  ) : (
                    <MessageCircle size={14} />
                  )}
                  <span className="truncate">{label(t.anchor)}</span>
                </button>
                <small>v{t.version}</small>
                {canEdit ? (
                  <button
                    disabled={loading}
                    className={'icon complete' + (t.resolved ? ' success' : '')}
                    title={t.resolved ? '重新打开' : '标记已解决'}
                    aria-label={t.resolved ? '重新打开' : '标记已解决'}
                    onClick={(e) => {
                      e.stopPropagation()
                      act(async () => {
                        await send({ thread: t.id, resolved: !t.resolved })
                        choose(undefined)
                      })
                    }}
                  >
                    {t.resolved ? <RotateCcw /> : <CheckCircle2 />}
                  </button>
                ) : (
                  t.resolved && <Check size={16} />
                )}
              </div>
              {t.anchor.quote && <blockquote>{t.anchor.quote}</blockquote>}
              {t.messages.map((m, i) => (
                <div className={'post' + (i ? ' nested' : '')} key={i}>
                  <div className="row">
                    <Avatar name={m.author} illustrated={demo} />
                    <b className="truncate">{m.author}</b>
                    {m.ai && (
                      <span className="ai-badge">
                        <Sparkles />
                        AI
                      </span>
                    )}
                    <time>{relative(m.createdAt)}</time>
                  </div>
                  <p>{m.body}</p>
                </div>
              ))}
              {canComment && !t.resolved && (
                <button
                  className="reply"
                  onClick={(e) => {
                    e.stopPropagation()
                    cancel()
                    setReply(t)
                    input.current?.focus()
                  }}
                >
                  <Reply size={14} />
                  回复{ai ? ' AI' : ''}
                </button>
              )}
            </article>
          )
        })}
      </div>
      <Notice>{error}</Notice>
      {canComment ? (
        <div className="composer">
          {(anchor || reply) && (
            <div className="row target">
              <span className="truncate">
                {reply ? '回复 ' + reply.messages[0].author : label(anchor!) + ' ' + (anchor?.quote ?? '')}
              </span>
              <button
                className="icon"
                aria-label="取消定位"
                onClick={() => {
                  cancel()
                  setReply(undefined)
                }}
              >
                <X />
              </button>
            </div>
          )}
          <div className="compose-input">
            <textarea
              maxLength={8000}
              value={text}
              rows={2}
              ref={input}
              onChange={(e) => setText(e.target.value)}
              placeholder={reply ? '写下回复…' : anchor ? '添加批注…' : '发起讨论…'}
              aria-label="讨论内容"
              onKeyDown={(e) => {
                if (!e.nativeEvent.isComposing && (e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                  e.preventDefault()
                  submit()
                }
              }}
            />
            <div className="row">
              <small>⌘ / Ctrl + Enter 发送</small>
              <button
                disabled={!text.trim() || loading}
                className="primary round"
                aria-label="发送"
                onClick={submit}
              >
                <ArrowUp size={17} />
              </button>
            </div>
          </div>
        </div>
      ) : (
        <small className="read-note">你只有查看权限</small>
      )}
    </aside>
  )
}
