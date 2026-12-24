import { useState } from 'react'
import { Modal } from './ui'
import type { Conflict } from './useCanvas'
import { conflictLabel, conflictPreview, type Comparison, type Decision } from './canvasMerge'
import type { Design } from './protoData'

const sides = ['mine', 'team'] as const
const headings = { mine: '我的修改', team: '团队修改' }
const columns = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%, 170px),1fr))',
  gap: 10,
}
const readable = { whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', lineHeight: 1.6, minWidth: 0 } as const

function highlighted(text: string, other: string) {
  if (text === other) return text
  const a = [...text],
    b = [...other]
  let start = 0,
    end = 0
  while (start < a.length && a[start] === b[start]) start++
  while (end < Math.min(a.length, b.length) - start && a.at(-1 - end) === b.at(-1 - end)) end++
  if (start + end === a.length || (!start && !end)) return text
  return (
    <>
      {a.slice(0, start).join('')}
      <mark style={{ background: 'var(--tint)', color: 'inherit', fontWeight: 650 }}>
        {a.slice(start, a.length - end).join('')}
      </mark>
      {a.slice(a.length - end).join('')}
    </>
  )
}

function ComparisonRows({
  title,
  difference,
  chosen,
  choose,
}: {
  title: string
  difference: Comparison
  chosen?: Decision
  choose?: (side: Decision) => void
}) {
  const [expanded, expand] = useState(false)
  const { mine, team } = difference
  const previews = { mine: conflictPreview(mine, team), team: conflictPreview(team, mine) }
  return (
    <section className="field-conflict" style={{ minWidth: 0, overflowWrap: 'anywhere' }}>
      <b>{title}</b>
      {difference.path.endsWith('/rules') && (
        <p className="muted">同一状态收到事件时，按顺序执行第一条满足条件的规则。</p>
      )}
      <div className="row" style={columns}>
        {sides.map((side) => {
          const content = (
            <>
              <small className="muted">{headings[side]}</small>
              <span style={readable}>
                {highlighted(previews[side], previews[side === 'mine' ? 'team' : 'mine'])}
              </span>
            </>
          )
          return choose ? (
            <button
              key={side}
              type="button"
              aria-pressed={chosen === side}
              onClick={() => choose(side)}
              style={{ minWidth: 0 }}
            >
              {content}
            </button>
          ) : (
            <div
              key={side}
              style={{
                display: 'grid',
                alignContent: 'start',
                gap: 6,
                minWidth: 0,
                background: 'var(--solid)',
                border: '1px solid var(--line)',
                borderRadius: 12,
                padding: 14,
              }}
            >
              {content}
            </div>
          )
        })}
      </div>
      {(previews.mine !== mine || previews.team !== team) && (
        <details style={{ marginTop: 8 }} onToggle={(e) => expand(e.currentTarget.open)}>
          <summary style={{ cursor: 'pointer', color: 'var(--blue)' }}>查看完整对比</summary>
          {expanded && (
            <div
              tabIndex={0}
              role="region"
              aria-label={title + '完整对比'}
              style={{ ...columns, maxHeight: '38dvh', overflow: 'auto', marginTop: 8 }}
            >
              {sides.map((side) => (
                <div key={side} style={readable}>
                  <b>{headings[side]}</b>
                  {difference[side]}
                </div>
              ))}
            </div>
          )}
        </details>
      )}
    </section>
  )
}

export function CanvasConflict({
  design,
  value,
  resolve,
}: {
  design: Design
  value: Conflict
  resolve: (choice: Decision | Record<string, Decision>) => void
}) {
  const [chosen, select] = useState<Record<string, Decision>>({})
  const full = value.paths.find((c) => c.full)
  // Limit bulk decisions to the displayed fields. A newly exposed conflict
  // that requires discarding a whole canvas still needs explicit approval.
  const chooseAll = (side: Decision) => resolve(Object.fromEntries(value.paths.map((c) => [c.path, side])))
  const overview = (d: Design) =>
    [
      d.pages.length + ' 页',
      d.pages.reduce((n, p) => n + p.elements.length, 0) + ' 个图层',
      d.groups?.length && d.groups.length + ' 个选择组',
      d.variables?.length && d.variables.length + ' 个变量',
      d.machines?.length && d.machines.length + ' 个状态机',
    ]
      .filter(Boolean)
      .join(' · ')
  const differences = full ? (full.differences ?? []) : value.paths
  const choose = (path: string, side: Decision) => select({ ...chosen, [path]: side })
  return (
    <Modal
      title={full ? '选择完整画布' : '合并画布修改'}
      close={() => {}}
      required
      wide={!!full || differences.some((c) => c.mine.length > 60 || c.team.length > 60)}
    >
      <div className="stack">
        <p className="muted">
          {full
            ? `你和${value.author}的修改无法安全合并。同步后将保留所选画布，放弃另一份画布中的改动。`
            : `与${value.author}的修改有 ${value.paths.length} 处冲突。请逐项选择要保留的值，其他改动会自动合并。`}
        </p>
        {full?.reason && (
          <div className="notice" style={{ overflowWrap: 'anywhere' }}>
            {full.reason}
          </div>
        )}
        {differences.map((c) => (
          <ComparisonRows
            key={c.path}
            title={conflictLabel(c.path, value.base, design, value.theirs)}
            difference={c}
            chosen={chosen[c.path]}
            choose={full ? undefined : (side) => choose(c.path, side)}
          />
        ))}
        {full && (
          <section className="field-conflict">
            <b>{full.path}</b>
            <div className="row" style={columns}>
              {sides.map((side) => (
                <button
                  key={side}
                  type="button"
                  aria-pressed={chosen[full.path] === side}
                  onClick={() => choose(full.path, side)}
                >
                  {full[side]}
                  <small>{overview(side === 'mine' ? design : value.theirs)}</small>
                </button>
              ))}
            </div>
          </section>
        )}
        <div className="actions">
          {value.paths.length > 1 && (
            <>
              <button className="soft" onClick={() => chooseAll('mine')}>
                全部选我的
              </button>
              <button className="soft" onClick={() => chooseAll('team')}>
                全部选团队
              </button>
            </>
          )}
          <button
            className="primary"
            disabled={value.paths.some((c) => !chosen[c.path])}
            onClick={() => resolve(chosen)}
          >
            {full ? '使用所选画布并同步' : '合并并同步'}
          </button>
        </div>
      </div>
    </Modal>
  )
}
