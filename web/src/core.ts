import type { Design } from './protoData'
export type Role = 'owner' | 'editor' | 'commenter' | 'viewer'
export type Status = 'draft' | 'review' | 'approved'
export type Kind = 'app' | 'h5' | 'web'
export type User = { id: string; name: string }
export type AppConfig = {
  registrationCode: boolean
  canvasReferences?: boolean
  canvasLayerPatches?: boolean
  workspaceId?: string
  user: User | null
  edition?: string
  features?: Record<string, boolean>
}
export type Member = User & { role: Role }
export type Project = {
  archived?: boolean
  cursor?: string
  id: string
  title: string
  role: Role
  version: number
  status: Status
  updatedAt: string
  kind: Kind
}
export type Detail = Project & { document: string; design: Design; author: string }
export type Anchor = {
  type: 'page' | 'document' | 'project'
  pageId?: string
  x?: number
  y?: number
  quote?: string
}
export type Message = { author: string; body: string; createdAt: string; ai: boolean }
export type Thread = {
  id: string
  version: number
  anchor: Anchor
  resolved: boolean
  messages: Message[]
  createdAt: string
}
export type Version = {
  status?: Status
  ai?: boolean
  version: number
  title: string
  author: string
  summary: string
  createdAt: string
}
export type Log = { author: string; action: string; createdAt: string; ai: boolean }
export type Pass = {
  id: string
  version?: number
  scope?: string
  name?: string
  expiresAt: string
  multiProject?: boolean
}
export type Tab = 'design' | 'doc' | 'delivery'
export const roles = { owner: '负责人', editor: '可编辑', commenter: '可评论', viewer: '仅查看' }
export const statuses = { draft: '草稿', review: '评审中', approved: '已确认' }
export const kinds = { app: 'App', h5: 'H5', web: '网页' }
export const time = (value: string) =>
  new Date(value).toLocaleString('zh-CN', {
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  })
export function relative(value: string) {
  const minutes = Math.floor((Date.now() - Date.parse(value)) / 60000)
  if (minutes < 1) return '刚刚'
  if (minutes < 60) return minutes + ' 分钟前'
  if (minutes < 1440) return Math.floor(minutes / 60) + ' 小时前'
  return time(value)
}
export class ApiError extends Error {
  status: number
  constructor(message: string, status: number) {
    super(message)
    this.status = status
  }
}
let expectedUser = ''
let expectedWorkspace = ''
export function expectUser(user: User | null, workspaceId?: string) {
  expectedUser = user?.id ?? ''
  expectedWorkspace = expectedUser && workspaceId ? workspaceId : ''
}
export async function api<T>(
  path: string,
  body?: unknown,
  method = body === undefined ? 'GET' : 'POST',
  signal?: AbortSignal,
): Promise<T> {
  const checked =
    expectedUser && !['/config', '/login', '/register'].includes(path) && !path.startsWith('/shared/')
  const headers: Record<string, string> = { 'Content-Type': 'application/json' }
  if (checked) {
    headers['X-Forma-User'] = expectedUser
    if (expectedWorkspace) headers['X-Forma-Workspace'] = expectedWorkspace
  }
  const resp = await fetch('/api' + path, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: signal ?? AbortSignal.timeout(30000),
  })
  const result = await resp.json().catch(() => null)
  if (checked && resp.status === 401) window.dispatchEvent(new Event('forma:reauth'))
  if (!resp.ok || !result) throw new ApiError(result?.error ?? '请求失败，请稍后重试', resp.status)
  return result
}
export function message(e: unknown) {
  return e instanceof ApiError ? e.message : '连接失败，请检查网络后重试'
}
export function download(filename: string, content: string, type = 'application/json') {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(new Blob([content], { type }))
  link.download = filename.replace(/[/\\?%*:|"<>]/g, '-')
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 2000)
}
export const sampleDoc = `# 漫游旅行 App

让旅行者从一个目的地出发，找到下一段旅程。

## 01  [探索首页](#page/explore)

用户打开应用后可以浏览编辑精选的目的地。点击布莱埃斯湖卡片进入目的地详情，返回时保留原浏览位置。

- 首屏优先展示目的地名称、国家和封面。
- 图片加载失败时使用中性灰色背景，保留可读的文字信息。
- 列表为空时展示「暂无推荐」，提供刷新入口。

## 02  [目的地详情](#page/detail)

展示目的地介绍与行程信息。用户点击收藏后，可在「我的收藏」中找到该目的地。

| 用户操作 | 预期结果 |
| --- | --- |
| 首次收藏 | 图标点亮，提示已加入收藏 |
| 重复点击 | 取消收藏，可再次加入 |
| 请求失败 | 恢复原状态，提供重试提示 |

## 03  [我的收藏](#page/favorites)

按收藏时间倒序展示，不重复添加同一目的地。移除最后一项后，展示返回探索页的入口。

## 验收条件

- [ ] 可从探索页进入详情，再返回原页面
- [ ] 收藏状态在详情与列表之间保持一致
- [ ] 弱网时可以重新加载，不丢失原有收藏

> 原型覆盖主要跳转。弱网、空状态及持久化由研发按本页规则实现。`
export const initialDoc = (title: string) =>
  '# ' +
  title +
  '\n\n## 背景与目标\n\n\n## 用户流程\n\n\n## 页面与交互规则\n\n\n## 异常与边界\n\n\n## 验收条件\n\n- [ ] '
