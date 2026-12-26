import { useEffect, useRef, useState } from 'react'
import { ArrowUpRight, FileClock } from 'lucide-react'
import { api, message, type Detail } from './core'
import { Modal, Notice } from './ui'
import { equalDesign } from './canvasMerge'
import { figmaGuide, figmaURL, guideSummary } from './designGuide'
import type { DesignGuide } from './protoData'
import './design-guide.css'

type Choice = 'prototype' | DesignGuide['kind']
const choices = [
  ['prototype', '直接按原型开发', '沿用现有规范，无需另做 UI 稿。'],
  ['ui', '在 Forma 制作 UI 稿', '沿用画板和交互，保留原型对照。'],
  ['figma', '关联 Figma 设计稿', '视觉看 Figma，交互看 Forma。'],
] as const

type Props = {
  baseline: Detail
  initial?: DesignGuide
  demo: boolean
  dirty: boolean
  editable: boolean
  blocked: boolean
  close: () => void
  compare: (source: Detail) => void
  save: () => void
  apply: (guide?: DesignGuide) => void
}

export function DesignGuideDialog({
  baseline,
  initial,
  demo,
  dirty,
  editable,
  blocked,
  close,
  compare,
  save,
  apply,
}: Props) {
  const [opening] = useState({ version: baseline.version, guide: initial })
  const stale = baseline.version !== opening.version || !equalDesign(initial, opening.guide)
  const destination = useRef<HTMLDivElement>(null)
  const [choice, select] = useState<Choice>(initial?.kind ?? 'prototype')
  const [link, input] = useState(initial?.kind === 'figma' ? figmaURL(initial) : '')
  const [busy, wait] = useState(false)
  const [error, report] = useState('')
  const alive = useRef(false)
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])
  const source = initial?.kind === 'ui' ? initial.sourceVersion : undefined
  const start = choice === 'ui' && initial?.kind !== 'ui'
  const unsaved = start && dirty && !demo
  const external = choice === 'figma' ? figmaGuide(link) : undefined
  const next =
    choice === 'ui'
      ? initial?.kind === 'ui'
        ? initial
        : { kind: 'ui' as const, sourceVersion: baseline.version }
      : external
  const changed = !equalDesign(next, initial)
  const invalid = choice === 'figma' && !external
  const canApply = editable && (changed || invalid || choice === 'ui')
  function choose(next: Choice) {
    select(next)
    report('')
    if (next === 'figma')
      requestAnimationFrame(() => destination.current?.scrollIntoView({ block: 'nearest' }))
  }

  async function viewSource() {
    if (!source || busy) return
    wait(true)
    report('')
    try {
      const reference =
        baseline.version === source
          ? baseline
          : await api<Detail>('/projects/' + baseline.id + '/versions/' + source)
      if (alive.current) compare(reference)
    } catch (err) {
      if (alive.current) {
        report(message(err))
        wait(false)
      }
    }
  }
  return (
    <Modal title="设计交付依据" close={close}>
      <div className="stack guide-dialog">
        {editable ? (
          <div className="guide-options" role="radiogroup" aria-label="研发按哪份设计实现">
            {choices.map(([key, label, help]) => (
              <label key={key} className="guide-choice">
                <input
                  type="radio"
                  name="guide-kind"
                  value={key}
                  checked={choice === key}
                  onChange={() => choose(key)}
                />
                <span>
                  <strong>{label}</strong>
                  <small>{help}</small>
                </span>
              </label>
            ))}
          </div>
        ) : (
          <p>{guideSummary(initial)}</p>
        )}
        {choice === 'ui' &&
          (source ? (
            <button className="soft" disabled={busy || stale} onClick={viewSource}>
              <FileClock />
              对照原型 v{source} 与 UI 稿
            </button>
          ) : start ? (
            <p className="muted">
              {unsaved
                ? '先保存原型，再回到这里开始制作 UI 稿。'
                : '以 v' + baseline.version + ' 为原型参照，后续编辑将写入同一个项目的草稿。'}
            </p>
          ) : (
            <p className="muted">此稿来自其他项目，本项目没有对应的原型版本。</p>
          ))}
        {choice === 'figma' && (
          <div className="guide-figma" ref={destination}>
            {editable && (
              <label>
                Figma 文件或画框链接
                <input
                  type="url"
                  value={link}
                  autoComplete="off"
                  spellCheck={false}
                  aria-invalid={invalid && !!link}
                  placeholder="https://www.figma.com/design/…"
                  onChange={(e) => input(e.target.value)}
                />
              </label>
            )}
            {external ? (
              <>
                <a target="_blank" href={figmaURL(external)} rel="noopener noreferrer">
                  打开 Figma{external.nodeId ? ' 画框' : ' 文件'}
                  <ArrowUpRight size={15} />
                </a>
                <small>
                  {external.versionId
                    ? '已指定 Figma 版本 ' + external.versionId
                    : '链接会随文件更新，定稿时请关联历史版本。'}
                </small>
              </>
            ) : (
              link && <Notice>请输入 figma.com 的设计文件链接，检查画框和版本编号。</Notice>
            )}
            <small>项目和分享页会显示链接，查看设计仍需 Figma 权限。</small>
          </div>
        )}
        {changed && initial && choice !== initial.kind && (
          <small>切换依据会保留当前画板和历史版本，不会还原画面。</small>
        )}
        {stale && editable ? (
          <Notice>协作者已更改版本或交付依据。请保留需要的链接，重新打开后核对。</Notice>
        ) : (
          blocked && editable && <Notice>请等待同步完成，或先处理协作冲突。</Notice>
        )}
        <Notice>{error}</Notice>
        <div className="actions">
          <button className="soft" onClick={close}>
            {canApply ? '取消' : '关闭'}
          </button>
          {canApply && (
            <button
              className="primary"
              disabled={blocked || invalid || busy || stale}
              onClick={() => (unsaved ? save() : apply(next))}
            >
              {unsaved
                ? '先保存原型'
                : start
                  ? '开始制作 UI 稿'
                  : choice === 'ui'
                    ? '继续编辑 UI 稿'
                    : choice === 'figma'
                      ? '关联设计稿'
                      : '按原型开发'}
            </button>
          )}
        </div>
      </div>
    </Modal>
  )
}
