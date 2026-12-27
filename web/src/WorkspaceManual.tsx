import { useRef, useState } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  FileText,
  Link2,
  ListChecks,
  Monitor,
  MousePointer2,
  PackageCheck,
  Pencil,
  ShoppingBag,
  Sparkles,
  SquareTerminal,
  Users,
  type LucideIcon,
} from 'lucide-react'
import { CopyButton, Logo } from './ui'
import { Appearance } from './Appearance'
import { AccountMenu, PasswordDialog } from './Account'
import { edition } from '@edition'
import type { EditionRouteContext } from './edition'
import { lessons, type Lesson } from './workspaceLessons'
import './workspaceManual.css'

type Panel = {
  icon: LucideIcon
  title: string
  lines: string[]
  action: string
}
export type Diagrams = Record<string, Panel[]>
export type GuideExtension = {
  label: string
  overview: string
  lessons: Lesson[]
  tips: Record<string, string>
  diagrams: Diagrams
}

const basic: Diagrams = {
  connect: [
    { icon: Sparkles, title: '连接 AI', lines: ['客户端名称', '仅读取 · 7 天后失效'], action: '创建令牌' },
    {
      icon: SquareTerminal,
      title: 'AI 客户端',
      lines: ['MCP 连接配置', 'Authorization  ••••'],
      action: '读取当前项目',
    },
  ],
  brief: [
    { icon: Sparkles, title: 'AI 客户端', lines: ['购物车结算', '补充异常和验收条件'], action: '先拟大纲' },
    { icon: FileText, title: '需求', lines: ['## 验收条件', '库存不足时禁止下单'], action: '预览' },
  ],
  design: [
    { icon: ShoppingBag, title: '购物车', lines: ['商品 × 1'], action: '去结算' },
    { icon: ClipboardCheck, title: '确认订单', lines: ['核对地址'], action: '提交订单' },
    { icon: PackageCheck, title: '支付结果', lines: ['支付成功'], action: '查看订单' },
  ],
  document: [
    { icon: Pencil, title: '编辑', lines: ['## 结算规则', '库存不足时禁止下单'], action: '关联画板' },
    { icon: FileText, title: '预览', lines: ['结算规则', '库存不足时禁止下单'], action: '确认订单' },
  ],
  canvas: [
    { icon: MousePointer2, title: '购物车', lines: ['选中按钮图层', '去结算'], action: '连线' },
    { icon: Monitor, title: '确认订单', lines: ['核对收货地址', '选择付款方式'], action: '演示' },
  ],
  handoff: [
    { icon: Users, title: '分享项目', lines: ['邀请研发同事', '核对成员权限'], action: '复制成员入口' },
    { icon: Link2, title: '开发用稿', lines: ['购物车结算', '核对页面和跳转'], action: '按原型开发' },
  ],
  delivery: [
    { icon: ListChecks, title: '交付', lines: ['核对提交版本', '处理评审意见'], action: '确认交付' },
    { icon: PackageCheck, title: '交付材料', lines: ['需求文档', '可演示的原型'], action: '导出项目' },
  ],
}

function Diagram({ panels }: { panels: Panel[] }) {
  return (
    <figure className="wm-map" aria-label="操作示意图" data-boards={panels.length === 3 || undefined}>
      {panels.map(({ icon: Icon, title, lines, action }, i) => (
        <div className="wm-node" key={title}>
          {i > 0 && <ArrowRight className="wm-route" aria-hidden="true" />}
          <div className="wm-screen">
            <strong>
              <Icon size={16} aria-hidden="true" />
              {title}
            </strong>
            {panels.length === 3 && <i aria-hidden="true" />}
            {lines.map((line) => (
              <span key={line}>{line}</span>
            ))}
            <b>{action}</b>
          </div>
        </div>
      ))}
    </figure>
  )
}

export function WorkspaceManual({
  extension,
  me,
  config,
  hash,
  navigate,
  logout,
}: EditionRouteContext & { extension?: GuideExtension }) {
  const [password, showPassword] = useState(false)
  const prompt = useRef<HTMLDivElement>(null)
  const id = hash.split('/')[1]
  const section = extension?.lessons.some((l) => l.id === id) ? extension : undefined
  const list = section?.lessons ?? lessons
  const index = Math.max(
    0,
    list.findIndex((l) => l.id === id),
  )
  const lesson = list[index]
  const tip = !section && extension?.tips[lesson.id]
  const next = list[index + 1]
  const panels = (section?.diagrams ?? basic)[lesson.id]
  const select = (n: number) => navigate('#guide/' + list[n].id)
  const AccountExtra = edition.slots.homeAccountMenuExtra
  const back = me ? '返回我的项目' : '返回首页'
  return (
    <div className="wm-page">
      <header className="wm-header">
        <div className="row start">
          <button className="icon" onClick={() => navigate('')} title={back} aria-label={back}>
            <ArrowLeft />
          </button>
          <Logo />
          <h1>操作说明</h1>
        </div>
        <div className="ph-actions">
          <Appearance />
          {me && (
            <AccountMenu name={me.name} password={() => showPassword(true)} logout={logout}>
              {AccountExtra && <AccountExtra config={config} navigate={navigate} />}
            </AccountMenu>
          )}
        </div>
      </header>
      {me && password && <PasswordDialog close={() => showPassword(false)} />}
      <main className="workspace-manual">
        <nav aria-label="说明目录" className="wm-toc">
          {extension && (
            <div role="group" aria-label="说明版本" className="seg">
              <button aria-pressed={!section} onClick={() => section && navigate('#guide')}>
                基础版
              </button>
              <button
                aria-pressed={!!section}
                onClick={() => !section && navigate('#guide/' + extension.lessons[0].id)}
              >
                {extension.label}
              </button>
            </div>
          )}
          <div className="wm-chapters">
            {list.map((item, i) => (
              <a key={item.id} href={'#guide/' + item.id} aria-current={i === index ? 'step' : undefined}>
                <span>{String(i + 1).padStart(2, '0')}</span>
                {item.title}
              </a>
            ))}
          </div>
          <select
            aria-label="选择章节"
            value={index}
            onChange={(event) => select(Number(event.target.value))}
          >
            {list.map((item, i) => (
              <option value={i} key={item.id}>
                {i + 1}. {item.title}
              </option>
            ))}
          </select>
          {section && <p>{section.overview}</p>}
        </nav>
        <div className="wm-reader">
          <article key={lesson.id} tabIndex={0} aria-label={lesson.title}>
            <div className="wm-heading">
              <h2 aria-live="polite">{lesson.title}</h2>
              {lesson.prompt && (
                <button onClick={() => prompt.current?.focus()}>
                  <Sparkles size={15} />
                  查看提示词
                </button>
              )}
            </div>
            <p>{lesson.intro}</p>
            {panels && <Diagram panels={panels} />}
            <ol>
              {lesson.steps.map(({ title, body }, i) => (
                <li key={title}>
                  <span aria-hidden="true">{i + 1}</span>
                  <div>
                    <h3>{title}</h3>
                    <p>{body}</p>
                  </div>
                </li>
              ))}
            </ol>
            {tip && <p className="wm-tip">{tip}</p>}
            {lesson.prompt && (
              <div ref={prompt} tabIndex={-1} className="wm-prompt">
                <div>
                  <strong>试试这段提示词</strong>
                  <CopyButton value={lesson.prompt} label="复制提示词" />
                </div>
                <p>{lesson.prompt}</p>
              </div>
            )}
          </article>
          <footer>
            <button disabled={index === 0} onClick={() => select(index - 1)}>
              <ChevronLeft />
              上一节
            </button>
            <small aria-live="polite">
              {index + 1} / {list.length}
            </small>
            {next ? (
              <button onClick={() => select(index + 1)}>
                下一节
                <ChevronRight />
              </button>
            ) : (
              <button onClick={() => select(0)}>回到开头</button>
            )}
          </footer>
        </div>
      </main>
    </div>
  )
}
