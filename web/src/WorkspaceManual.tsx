import { Fragment, useRef, useState } from 'react'
import { ArrowLeft, ChevronLeft, ChevronRight, Sparkles, ZoomIn } from 'lucide-react'
import { CopyButton, Logo, Modal } from './ui'
import connect from './guide/connect.png'
import brief from './guide/brief.png'
import design from './guide/design.png'
import documentImage from './guide/document.png'
import canvas from './guide/canvas.png'
import handoff from './guide/handoff.png'
import delivery from './guide/delivery.png'
import { Appearance } from './Appearance'
import { AccountMenu, PasswordDialog } from './Account'
import { edition } from '@edition'
import type { EditionRouteContext } from './edition'
import { lessons, type Lesson } from './workspaceLessons'
import './workspaceManual.css'

type Figure = { src: string; caption: string }
export type GuideExtension = {
  title: string
  badge: string
  availability: Record<string, string>
  tipLabels: Record<string, string>
  related: Record<string, { id: string; reason: string }>
  lessons: Lesson[]
  tips: Record<string, string>
  figures: Record<string, Figure>
}

const basic: Record<string, Figure> = {
  connect: { src: connect, caption: '在「授权项目」核对 App 和 Web，先选「仅读取」比较两端的设计。' },
  brief: { src: brief, caption: '在需求预览中核对首次收藏、重复点击和请求失败时的预期结果。' },
  design: { src: design, caption: '从探索首页进入目的地详情，再到我的收藏。底部的「演示」可试走全程。' },
  document: { src: documentImage, caption: '编辑时用左上角「关联画板」插入链接，点右上角「预览」检查结果。' },
  canvas: { src: canvas, caption: '选中「加入我的收藏」图层后，在连线工具栏核对目标画板。' },
  handoff: { src: handoff, caption: '在「交付检查」里选择开发用稿，让研发知道以哪份设计为准。' },
  delivery: { src: delivery, caption: '从「交付检查」核对文档、画板和讨论，再导出所需文件。' },
}

function Screenshot({ image, title }: { image: Figure; title: string }) {
  const [open, setOpen] = useState(false)
  return (
    <figure className="wm-figure">
      <button
        type="button"
        aria-haspopup="dialog"
        aria-label={'放大截图 · ' + title}
        onClick={() => setOpen(true)}
      >
        <img src={image.src} alt={image.caption} />
        <span>
          <ZoomIn size={16} />
          放大
        </span>
      </button>
      <figcaption>
        <strong>界面截图</strong>
        {image.caption}
      </figcaption>
      {open && (
        <Modal wide title={title + ' · 界面截图'} close={() => setOpen(false)}>
          <div className="wm-original" tabIndex={0}>
            <img src={image.src} alt={image.caption} />
          </div>
        </Modal>
      )}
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
  const list = extension ? [...lessons, ...extension.lessons] : lessons
  const index = Math.max(
    0,
    list.findIndex((l) => l.id === id),
  )
  const lesson = list[index]
  const tip = extension?.tips[lesson.id]
  const availability = extension?.availability[lesson.id]
  const related = extension?.related[lesson.id]
  const more = list.find((item) => item.id === related?.id)
  const next = list[index + 1]
  const image = extension?.figures[lesson.id] ?? basic[lesson.id]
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
          <div className="wm-chapters">
            {extension && <h2>项目操作</h2>}
            {list.map((item, i) => (
              <Fragment key={item.id}>
                {i === lessons.length && extension && <h2>{extension.title}</h2>}
                <a href={'#guide/' + item.id} aria-current={i === index ? 'step' : undefined}>
                  <span>{String(i + 1).padStart(2, '0')}</span>
                  {item.title}
                  {extension?.availability[item.id] && <small>{extension.badge}</small>}
                </a>
              </Fragment>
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
                {extension?.availability[item.id] ? ' · ' + extension.badge : ''}
              </option>
            ))}
          </select>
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
            {availability && <small className="wm-availability">{availability} 可用</small>}
            <p>{lesson.intro}</p>
            <details className="wm-options">
              <summary>
                <strong>选项说明</strong>
                <span>
                  {lesson.options
                    .slice(0, 3)
                    .map((o) => o.title)
                    .join('、')}
                  等 {lesson.options.length} 项
                </span>
                <ChevronRight size={16} aria-hidden="true" />
              </summary>
              <dl>
                {lesson.options.map(({ title, body }) => (
                  <Fragment key={title}>
                    <dt>{title}</dt>
                    <dd>{body}</dd>
                  </Fragment>
                ))}
              </dl>
            </details>
            {image && <Screenshot image={image} title={lesson.title} />}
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
            <div className="wm-outcome">
              <h3>如何确认已完成</h3>
              <p>{lesson.outcome}</p>
            </div>
            {tip && (
              <div className="wm-tip">
                {extension?.tipLabels[lesson.id] && (
                  <small className="wm-availability">{extension.tipLabels[lesson.id]}</small>
                )}
                <p>{tip}</p>
              </div>
            )}
            {lesson.prompt && (
              <div ref={prompt} tabIndex={-1} className="wm-prompt">
                <div>
                  <strong>试试这段提示词</strong>
                  <CopyButton value={lesson.prompt} label="复制提示词" />
                </div>
                <p>{lesson.prompt}</p>
              </div>
            )}
            {more && related && (
              <div className="wm-related">
                <p>{related.reason}</p>
                <a href={'#guide/' + more.id}>
                  {more.title}
                  <ChevronRight size={15} />
                </a>
                <small>{extension?.availability[more.id]}</small>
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
