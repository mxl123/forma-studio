import {
  AlignHorizontalJustifyStart,
  AlignHorizontalJustifyCenter,
  AlignHorizontalJustifyEnd,
  AlignVerticalJustifyStart,
  AlignVerticalJustifyCenter,
  AlignVerticalJustifyEnd,
  AlignHorizontalSpaceBetween,
  AlignVerticalSpaceBetween,
  Copy,
  Trash2,
  Lock,
  LockOpen,
  Eye,
  EyeOff,
  Group,
  Ungroup,
  X,
  type LucideIcon,
} from 'lucide-react'
import { bounds, units, type Align, type LayerAction, type LayerControls } from './layerActions'
import type { Layer } from './protoData'
import './layer-tools.css'

const alignments: [Align, string, LucideIcon][] = [
  ['left', '左对齐', AlignHorizontalJustifyStart],
  ['centerX', '水平居中', AlignHorizontalJustifyCenter],
  ['right', '右对齐', AlignHorizontalJustifyEnd],
  ['top', '顶对齐', AlignVerticalJustifyStart],
  ['centerY', '垂直居中', AlignVerticalJustifyCenter],
  ['bottom', '底对齐', AlignVerticalJustifyEnd],
  ['spaceX', '水平等距', AlignHorizontalSpaceBetween],
  ['spaceY', '垂直等距', AlignVerticalSpaceBetween],
]
export function LayerTools({
  controls,
  items,
  close,
  compact = false,
}: {
  controls: LayerControls
  items: Layer[]
  close: () => void
  compact?: boolean
}) {
  const locked = items.some((l) => l.locked)
  const hidden = items.some((l) => l.hidden)
  const groups = units(items)
  const grouped = items.some((l) => l.groupId)
  const { w, h } = bounds(items)
  function button(title: string, Icon: LucideIcon, action: LayerAction, disabled = false) {
    return (
      <button
        key={title}
        type="button"
        aria-label={title}
        title={title}
        disabled={disabled}
        onClick={() => controls.run(controls.ids, action)}
      >
        <Icon size={16} />
      </button>
    )
  }
  return (
    <section aria-label="选区操作" className={'fp-batch' + (compact ? ' fp-quick' : '')}>
      <div className="fp-batch-title">
        <b>
          {groups.length === 1 && grouped ? '组合 · ' : ''}
          {items.length} 层
        </b>
        {!compact && (
          <small>
            {w} × {h}
          </small>
        )}
      </div>
      {!locked && groups.length >= 2 && (
        <div className="fp-batch-grid">
          {alignments.map(([action, title, Icon], i) =>
            button(title, Icon, { align: action }, i > 5 && groups.length < 3),
          )}
        </div>
      )}
      <div className="fp-batch-ops">
        {!locked && groups.length > 1 && button('组合', Group, 'group')}
        {!locked && grouped && button('取消组合', Ungroup, 'ungroup')}
        {button(locked ? '解锁' : '锁定', locked ? LockOpen : Lock, locked ? 'unlock' : 'lock')}
        {button(hidden ? '显示' : '隐藏', hidden ? Eye : EyeOff, hidden ? 'show' : 'hide')}
        {!locked && button('创建副本', Copy, 'duplicate')}
        {!locked && button('删除图层', Trash2, 'delete')}
        <button type="button" title="取消选择" aria-label="取消选择" onClick={close}>
          <X size={16} />
        </button>
      </div>
    </section>
  )
}
