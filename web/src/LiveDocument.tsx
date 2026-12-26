import { lazy, Suspense, useEffect, useMemo, useSyncExternalStore } from 'react'
import { CloudCheck, CloudOff, LoaderCircle, UsersRound } from 'lucide-react'
import { type EditorState, type Transaction } from '@codemirror/state'
import { ApiError, api, download, message } from './core'
import { uuid } from './uuid'
import { difference, LiveBuffer, type LivePeer, type LiveReply, type Recovery } from './liveBuffer'
import './live.css'

const Surface = lazy(() => import('./LiveSurface'))
type Options = {
  projectId: string
  userId: string
  version: number
  active: boolean
  enabled: boolean
  onChange: (text: string) => void
  onError: (error: unknown) => void
}
type SurfaceHandle = {
  apply: (tx: Transaction) => void
  focus: () => void
  composing: () => boolean
}
type LocalStatus = 'loading' | 'syncing' | 'online' | 'offline' | 'blocked'
const storagePrefix = 'forma:markdown:'
const normalize = (s: string) => s.replace(/\r\n?/g, '\n')

export class LiveDocument {
  private buffer?: LiveBuffer
  private recovery?: Recovery
  private mounted?: SurfaceHandle
  private options: Options
  private timer?: number
  private running?: Promise<void>
  private generation = 0
  private connected = false
  private failures = 0
  private head = 0
  private signature = ''
  private retrySoon = false
  private announce = false
  private value = ''
  private client = uuid()
  private serial = 0
  private watchers = new Set<() => void>()
  private recent = 0
  private lastStatus = ''
  surfaceID = 0
  peers: LivePeer[] = []
  status: LocalStatus = 'loading'
  error = ''
  storageIssue = false
  limitWarning = ''
  constructor(options: Options) {
    this.options = options
  }
  private get key() {
    return storagePrefix + this.options.userId + ':' + this.options.projectId
  }
  private get path() {
    return '/projects/' + this.options.projectId + '/live'
  }
  private get identity() {
    return this.options.userId + ':' + this.client
  }
  get text() {
    return this.value
  }
  get revision() {
    return this.buffer?.revision ?? 0
  }
  get pending() {
    return !!this.buffer?.pending
  }
  get ready() {
    return !!this.buffer && this.status !== 'blocked'
  }
  get editorState() {
    return this.buffer?.state
  }

  subscribe = (notify: () => void) => {
    this.watchers.add(notify)
    return () => {
      this.watchers.delete(notify)
    }
  }
  snapshot = () => this.serial
  private notify() {
    const key = JSON.stringify([
      this.status,
      this.error,
      this.storageIssue,
      this.limitWarning,
      this.pending,
      this.signature,
      this.ready,
      this.surfaceID,
    ])
    if (this.lastStatus === key) return
    this.lastStatus = key
    this.serial++
    for (const notify of this.watchers) notify()
  }
  private updateText() {
    if (!this.buffer) return
    const text = this.buffer.state.doc.toString()
    if (text !== this.value || this.announce) {
      this.value = text
      this.announce = false
      this.options.onChange(text)
    }
    try {
      if (this.pending) sessionStorage.setItem(this.key, JSON.stringify(this.buffer.recover(this.client)))
      else sessionStorage.removeItem(this.key)
      this.storageIssue = false
    } catch {
      this.storageIssue = this.pending
    }
  }
  configure(next: Options) {
    const changed = this.options.active !== next.active || this.options.version !== next.version
    if (this.options.version !== next.version) this.announce = true
    this.options = next
    if (changed) this.refresh()
  }
  start() {
    this.connected = true
    this.announce = true
    if (!this.buffer) {
      try {
        const cached = sessionStorage.getItem(this.key)
        if (cached) {
          const saved = JSON.parse(cached) as Recovery
          if (
            typeof saved.base === 'string' &&
            Array.isArray(saved.updates) &&
            Number.isSafeInteger(saved.revision) &&
            /^[0-9a-z-]{36}$/.test(saved.client)
          ) {
            this.recovery = saved
            this.client = saved.client
          }
        }
      } catch {
        this.storageIssue = true
      }
    }
    window.addEventListener('online', this.refresh)
    document.addEventListener('visibilitychange', this.refresh)
    this.refresh()
    return () => {
      this.connected = false
      this.generation++
      this.running = undefined
      clearTimeout(this.timer)
      window.removeEventListener('online', this.refresh)
      document.removeEventListener('visibilitychange', this.refresh)
    }
  }
  private schedule(ms: number) {
    clearTimeout(this.timer)
    if (!this.connected || this.status === 'blocked') return
    if (document.hidden && !this.pending && this.ready) return
    this.timer = window.setTimeout(() => {
      void this.round()
    }, ms)
  }
  refresh = () => {
    this.recent = Date.now()
    if (this.running) this.retrySoon = true
    else this.schedule(0)
  }
  private nextInterval() {
    if (this.failures) return Math.min(10000, 500 * 2 ** this.failures)
    if (this.retrySoon || this.head > this.revision || this.pending) return 30
    // The shell receives SSE invalidations after committed edits. Polling
    // covers peer presence, cursor movement and transport interruption.
    if (!this.options.active) return 15000
    if (this.peers.length && Date.now() - this.recent < 4000) return 380
    if (Date.now() - this.recent < 3000) return 680
    return 2800
  }
  private round(): Promise<void> {
    if (this.running) return this.running
    if (!this.connected || this.status === 'blocked') return Promise.resolve()
    if (this.mounted?.composing()) {
      this.schedule(100)
      return Promise.resolve()
    }
    clearTimeout(this.timer)
    this.retrySoon = false
    const generation = this.generation
    const active = this.options.active && !document.hidden
    const sel = active && this.mounted ? this.buffer?.state.selection.main : undefined
    const since = this.buffer?.revision ?? this.recovery?.revision ?? -1
    const common = { client: this.client, since, active, anchor: sel?.anchor ?? -1, head: sel?.head ?? -1 }
    const updates = this.buffer?.batch() ?? []
    const params = new URLSearchParams({
      client: this.client,
      since: String(since),
      active: active ? '1' : '0',
      anchor: String(common.anchor),
      head: String(common.head),
    })
    const request = updates.length
      ? api<LiveReply>(this.path + '?rebase=disjoint', { ...common, updates })
      : api<LiveReply>(this.path + '?' + params)
    const job = request
      .then((reply) => {
        if (this.generation !== generation) return
        if (this.mounted?.composing()) {
          // Pull the same cursor after composition. If a preceding push was
          // committed, it will be acknowledged through its ordered log entry.
          this.retrySoon = true
          return
        }
        this.receive(reply)
      })
      .catch((e) => {
        if (this.generation !== generation) return
        this.failures++
        if (e instanceof ApiError && [400, 413].includes(e.status)) this.status = 'blocked'
        else this.status = 'offline'
        this.error = message(e)
        if (e instanceof ApiError && [403, 404].includes(e.status)) {
          this.options.onError(e)
          this.peers = []
          this.signature = ''
        }
        this.notify()
      })
      .finally(() => {
        if (this.generation !== generation) return
        this.running = undefined
        this.schedule(this.nextInterval())
      })
    this.running = job
    return job
  }
  private receive(reply: LiveReply) {
    this.failures = 0
    this.error = ''
    this.head = reply.revision
    let changed = this.announce
    // Restore only after a successful ACL-checked read for this account.
    if (this.recovery) {
      const r = this.recovery
      this.recovery = undefined
      this.buffer = new LiveBuffer(this.identity, r.revision, r.base, r.updates)
      changed = true
    }
    if (reply.document !== undefined) {
      if (this.buffer?.pending) {
        this.status = 'blocked'
        this.error = '离线时间较长，请下载本地副本，核对团队草稿后再合并。'
        this.updateText()
        this.notify()
        return
      }
      this.surfaceID++
      this.buffer = new LiveBuffer(this.identity, reply.revision, reply.document)
      changed = true
    }
    if (!this.buffer) throw Error('缺少初始工作草稿')
    if (reply.updates.length) {
      const tr = this.buffer.receive(reply.updates)
      this.mounted?.apply(tr)
      this.recent = Date.now()
      changed = true
    }
    if (changed) this.updateText()
    const sig = JSON.stringify(reply.peers)
    if (sig !== this.signature) {
      this.peers = reply.peers
      if (this.peers.length) this.recent = Date.now()
      this.signature = sig
    }
    this.status = this.pending || this.head > this.revision ? 'syncing' : 'online'
    this.notify()
  }
  attach(handle: SurfaceHandle) {
    this.mounted = handle
    this.refresh()
    return () => {
      if (this.mounted === handle) this.mounted = undefined
      this.refresh()
    }
  }
  limit() {
    this.limitWarning = '正文不能超过 512 KiB，本次输入没有写入。'
    this.notify()
  }
  edited(state: EditorState) {
    if (!this.buffer) return
    const changed = this.buffer.state.doc !== state.doc
    const moved = !this.buffer.state.selection.eq(state.selection)
    this.buffer.state = state
    if (!changed) {
      if (moved && !this.pending && !this.running && !this.failures) {
        this.recent = Date.now()
        this.schedule(120)
      }
      return
    }
    this.limitWarning = ''
    this.recent = Date.now()
    this.updateText()
    if (this.status !== 'blocked' && this.status !== 'offline') this.status = 'syncing'
    this.notify()
    if (this.running) this.retrySoon = true
    else if (!this.failures) this.schedule(55)
  }
  selection() {
    const range = this.buffer?.state.selection.main
    return { start: range?.from ?? 0, end: range?.to ?? 0, text: this.text }
  }
  replace(raw: string, selectionStart?: number, selectionEnd?: number) {
    if (!this.buffer || !this.ready) return
    const text = normalize(raw)
    const selection =
      selectionStart === undefined
        ? undefined
        : {
            anchor: Math.min(text.length, selectionStart),
            head: Math.min(text.length, selectionEnd ?? selectionStart),
          }
    const tr = this.buffer.state.update({
      changes: difference(this.text, text),
      selection,
      scrollIntoView: !!selection,
      userEvent: 'input',
    })
    this.mounted?.apply(tr)
    this.edited(tr.state)
    if (selection) this.mounted?.focus()
  }
  insert(raw: string) {
    const { start, end, text } = this.selection()
    const content = normalize(raw)
    this.replace(text.slice(0, start) + content + text.slice(end), start + content.length)
  }
  async flush() {
    // Drain local edits and fetch any concurrent remote update before the
    // immutable publication endpoint compares the exact revision atomically.
    for (let i = 0; i < 80; i++) {
      if (!this.connected || this.status === 'blocked' || this.mounted?.composing()) break
      await this.round()
      if (this.failures) break
      if (this.ready && !this.pending && this.revision === this.head) return
    }
    throw new ApiError(this.error || '协作文档仍在同步，请稍后重试', 503)
  }
  recoverCopy() {
    download('本地待合并草稿.md', this.text, 'text/markdown')
    if (!confirm('确认已保存本地副本？将重新加载团队工作草稿。')) return
    try {
      sessionStorage.removeItem(this.key)
    } catch {
      /* Storage may be disabled. */
    }
    this.buffer = undefined
    this.recovery = undefined
    this.announce = true
    this.status = 'loading'
    this.error = ''
    this.notify()
    this.refresh()
  }
}

export function useLiveDocument(options: Options) {
  const live = useMemo(
    () => (options.enabled ? new LiveDocument(options) : undefined),
    [options.projectId, options.userId, options.enabled],
  )
  useEffect(() => {
    live?.configure(options)
  })
  useEffect(() => live?.start(), [live])
  useLiveStatus(live)
  return live
}
const emptySubscribe = () => () => {}
const emptyStatus = () => 0
function useLiveStatus(live?: LiveDocument) {
  return useSyncExternalStore(live?.subscribe ?? emptySubscribe, live?.snapshot ?? emptyStatus)
}

export function LiveStatus({ live }: { live?: LiveDocument }) {
  useLiveStatus(live)
  if (!live) return null
  const peers = live.peers
  const offline = live.status === 'offline'
  const blocked = live.status === 'blocked'
  const pending = live.status === 'loading' || live.status === 'syncing'
  const label = blocked
    ? live.error
    : offline
      ? '离线，正在重连'
      : live.storageIssue
        ? '同步中，请勿关闭页面'
        : live.status === 'loading'
          ? '连接中'
          : pending
            ? '同步中'
            : '草稿已同步'
  return (
    <div
      className={'live-status' + (blocked || offline ? ' has-issue' : '')}
      title={live.error || '仅有编辑权限的成员能看到工作草稿，保存版本后才会交付。'}
    >
      {peers.length > 0 && (
        <span className="live-people" title={peers.map((p) => p.name).join('、')}>
          <UsersRound size={14} />
          {peers
            .slice(0, 2)
            .map((p) => p.name)
            .join('、')}
          {peers.length > 2 ? ' 等 ' + peers.length + ' 人' : ''}
        </span>
      )}
      <span role="status">
        {blocked || offline ? (
          <CloudOff size={15} />
        ) : pending ? (
          <LoaderCircle size={15} />
        ) : (
          <CloudCheck size={15} />
        )}
        {label}
      </span>
      {live.limitWarning && (
        <span role="alert" className="live-warning">
          {live.limitWarning}
        </span>
      )}
      {blocked ? (
        <button type="button" onClick={() => live.recoverCopy()}>
          下载并核对
        </button>
      ) : (
        offline && (
          <button type="button" onClick={live.refresh}>
            重试
          </button>
        )
      )}
    </div>
  )
}

export function LiveEditor({ live, onFiles }: { live: LiveDocument; onFiles?: (files: File[]) => void }) {
  useLiveStatus(live)
  if (!live.ready) return <p className="live-wait">{live.error || '正在连接协作文档…'}</p>
  return (
    <Suspense fallback={<p className="live-wait">正在载入编辑器…</p>}>
      <Surface key={live.surfaceID} live={live} onFiles={onFiles} />
    </Suspense>
  )
}
