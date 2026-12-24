import { useState } from 'react'
import { Modal } from './ui'
import type { Conflict } from './useCanvas'
import type { Decision } from './canvasMerge'
import type { Design } from './protoData'

const labels: Record<string, string> = {
  name: '页面名称',
  text: '文字',
  link: '跳转',
  src: '图片',
  x: '横坐标',
  y: '纵坐标',
  w: '宽度',
  h: '高度',
  bg: '背景色',
  color: '颜色',
  icon: '图标',
  size: '大小',
  align: '对齐',
  weight: '字重',
  radius: '圆角',
  width: '页面宽度',
  height: '页面高度',
  device: '设备',
  behavior: '交互行为',
  visibleWhen: '显示条件',
  min: '最少可选数量',
  max: '最多可选数量',
  activeBg: '选中背景色',
  activeColor: '选中文字颜色',
  requireChange: '修改后才可提交',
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
  const full = value.paths.some((c) => c.full)
  // Limit bulk decisions to the displayed fields. A newly exposed conflict
  // that requires discarding a whole canvas still needs explicit approval.
  const chooseAll = (side: Decision) => resolve(Object.fromEntries(value.paths.map((c) => [c.path, side])))
  const overview = (d: Design) =>
    `${d.pages.length} 页 · ${d.pages.reduce((n, p) => n + p.elements.length, 0)} 个图层 · ${d.groups?.length ?? 0} 个选择组`
  const label = (path: string) => {
    const [, collection, id, key, layer, field] = path.split('/')
    if (!id) return path
    if (collection === 'groups') {
      if (id === '顺序') return '选择组顺序'
      const group = [...(design.groups ?? []), ...(value.theirs.groups ?? [])].find((g) => g.id === id)
      return ['选择组', group?.name || id, key === 'name' ? '组名' : labels[key] || key]
        .filter(Boolean)
        .join(' · ')
    }
    if (id === '顺序') return '页面顺序'
    const page = design.pages.find((p) => p.id === id)
    const other = value.theirs.pages.find((p) => p.id === id)
    const name = page?.name || other?.name || id
    if (layer === '顺序') return [name, '图层顺序'].join(' · ')
    const item = page?.elements.find((l) => l.id === layer) ?? other?.elements.find((l) => l.id === layer)
    const layerName = item?.text?.trim().slice(0, 30) || layer
    const attr = field || key
    return [name, layerName, attr === 'elements' ? '图层' : labels[attr] || attr].filter(Boolean).join(' · ')
  }
  return (
    <Modal title={full ? '选择完整画布' : '合并画布修改'} close={() => {}} required>
      <div className="stack">
        <p className="muted">
          {full
            ? `你和${value.author}的修改无法安全合并。同步后将保留所选画布，放弃另一份画布中的改动。`
            : `与${value.author}的修改有 ${value.paths.length} 处冲突。请逐项选择要保留的值，其他改动会自动合并。`}
        </p>
        {value.paths.map((c) => (
          <section className="field-conflict" key={c.path}>
            <b>{label(c.path)}</b>
            <div className="row">
              {(['mine', 'team'] as const).map((side) => (
                <button
                  key={side}
                  aria-pressed={side === chosen[c.path]}
                  onClick={() => select({ ...chosen, [c.path]: side })}
                >
                  {!full && <small>{side === 'mine' ? '我的修改' : '团队修改'}</small>}
                  {c[side]}
                  {full && <small>{overview(side === 'mine' ? design : value.theirs)}</small>}
                </button>
              ))}
            </div>
          </section>
        ))}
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
