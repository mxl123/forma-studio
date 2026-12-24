import { useRef, useState, type Ref } from 'react'
import {
  ArrowUpRight,
  BringToFront,
  Copy,
  Ellipsis,
  Eye,
  EyeOff,
  Group,
  LockKeyhole,
  LockKeyholeOpen,
  PenLine,
  SendToBack,
  Split,
  Trash2,
  Ungroup,
  Zap,
  type LucideIcon,
} from 'lucide-react'
import { CanvasMenu, type CanvasMenuItem } from './CanvasMenu'
import { expanded } from './layerOrder'
import { members, units, type LayerControls } from './layerActions'
import type { Layer, Page } from './protoData'
import { useRowSort } from './useRowSort'
import './layer-row.css'

type Props = {
  page: Page
  order: string[]
  layer: Layer
  name: string
  glyph: LucideIcon
  active?: Ref<HTMLButtonElement>
  selected: boolean
  multi: boolean
  blockDrag: boolean
  controls?: LayerControls
  choose: (layer: Layer) => void
  groupStart: boolean
  groupEnd: boolean
}

export function LayerRow({
  page,
  order,
  layer,
  name,
  glyph: Glyph,
  active,
  selected,
  multi,
  blockDrag,
  controls,
  choose,
  groupStart,
  groupEnd,
}: Props) {
  const [menu, show] = useState<{ x: number; y: number }>()
  const [renaming, rename] = useState<{ initial: string; previous?: string }>()
  const cancelled = useRef(false)
  const { id, locked, hidden, groupId } = layer
  const editing = controls && !locked && renaming
  const selection = selected && controls ? controls.ids : [id]
  const sortable = useRowSort({
    id,
    label: selection.length > 1 ? selection.length + ' 个图层' : name,
    disabled: !controls || blockDrag || !!editing,
    onDrop: (target, edge) => controls?.run(expanded(page, selection), { target, edge }),
  })
  function editName() {
    if (!controls || locked) return
    cancelled.current = false
    rename({ initial: Array.from(name).slice(0, 80).join(''), previous: layer.name })
  }
  function open(button: HTMLElement) {
    const rect = button.getBoundingClientRect()
    show({ x: rect.right - 14, y: rect.top + rect.height / 2 })
  }
  function actions({ run }: LayerControls) {
    // A context click on an unselected group targets the group. Alt+click
    // explicitly selects just one member for independent edits.
    const ids = selected ? selection : expanded(page, [id])
    const targets = members(page, ids)
    const fixed = targets.some((l) => l.locked)
    const invisible = targets.some((l) => l.hidden)
    const size = ids.length
    const title = size > 1 ? ' ' + size + ' 个图层' : '图层'
    const entries: (CanvasMenuItem | null)[] = [
      {
        label: size > 1 ? '重命名此图层' : '重命名',
        icon: PenLine,
        shortcut: 'F2',
        disabled: locked,
        action: editName,
      },
      {
        label: '复制' + title,
        icon: Copy,
        action: () => run(ids, 'duplicate'),
        disabled: fixed || page.elements.length + size > 300,
      },
      null,
      {
        label: fixed ? '解锁' : '锁定',
        icon: fixed ? LockKeyholeOpen : LockKeyhole,
        action: () => run(ids, fixed ? 'unlock' : 'lock'),
      },
      {
        label: invisible ? '显示' : '隐藏',
        icon: invisible ? Eye : EyeOff,
        action: () => run(ids, invisible ? 'show' : 'hide'),
      },
    ]
    if (units(targets).length > 1)
      entries.push({ label: '组合', icon: Group, action: () => run(ids, 'group'), disabled: fixed })
    if (targets.some((l) => l.groupId))
      entries.push({
        label: '取消组合',
        icon: Ungroup,
        action: () => run(ids, 'ungroup'),
        disabled: blockDrag,
      })
    const set = new Set(expanded(page, ids))
    const atTop = page.elements.slice(-set.size).every((l) => set.has(l.id))
    const atBottom = page.elements.slice(0, set.size).every((l) => set.has(l.id))
    entries.push(
      null,
      {
        label: '置于顶层',
        icon: BringToFront,
        action: () => run([...set], 'front'),
        disabled: blockDrag || atTop,
      },
      {
        label: '置于底层',
        icon: SendToBack,
        action: () => run([...set], 'back'),
        disabled: blockDrag || atBottom,
      },
      null,
      {
        label: '删除' + title,
        icon: Trash2,
        danger: true,
        disabled: fixed,
        action: () => run(ids, 'delete'),
      },
    )
    return entries
  }
  const lockTitle = locked ? '解锁' : '锁定'
  const eyeTitle = hidden ? '显示' : '隐藏'
  return (
    <div
      className="layer-row"
      {...sortable.row}
      data-sort-group={groupId}
      data-group-start={groupStart || undefined}
      data-group-end={groupEnd || undefined}
      data-selected={selected || undefined}
      data-menu={menu ? '' : undefined}
      data-hidden={hidden || undefined}
      onContextMenu={(e) => {
        if (!controls || editing) return
        e.preventDefault()
        e.stopPropagation()
        show({ x: e.clientX, y: e.clientY })
      }}
      onKeyDown={(e) => {
        if (!controls || editing || menu || e.nativeEvent.isComposing) return
        const context = e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')
        if (!context && e.key !== 'F2') return
        e.preventDefault()
        e.stopPropagation()
        if (context) open(e.currentTarget)
        else editName()
      }}
    >
      <button
        type="button"
        ref={active}
        className="layer-pick"
        {...sortable.handle}
        aria-current={active ? 'true' : undefined}
        aria-pressed={controls ? selected : undefined}
        aria-keyshortcuts={controls ? (locked ? 'Shift+F10' : 'Shift+F10 F2') : undefined}
        title={name + ' · ' + id + (groupId ? ' · Alt+单击选中组内图层' : '')}
        onDoubleClick={editName}
        onClick={(e) =>
          controls
            ? controls.select(id, multi || e.metaKey || e.ctrlKey, e.shiftKey, e.altKey, order)
            : choose(layer)
        }
      >
        <Glyph size={15} aria-hidden="true" />
        <span>{name}</span>
        <i className="layer-status">
          {groupStart && <Group aria-label="已组合" size={13} />}
          {layer.visibleWhen && <Split aria-label="有显示条件" size={13} />}
          {layer.behavior && <Zap aria-label="已绑定交互" size={13} />}
          {layer.link && <ArrowUpRight aria-label="页面跳转" size={13} />}
          {!controls && locked && <LockKeyhole aria-label="已锁定" size={13} />}
          {!controls && hidden && <EyeOff aria-label="已隐藏" size={13} />}
        </i>
      </button>
      {editing && (
        <input
          aria-label="重命名图层"
          className="layer-rename"
          defaultValue={editing.initial}
          autoFocus
          maxLength={80}
          placeholder="恢复默认名称"
          onFocus={(e) => e.currentTarget.select()}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing || (e.key !== 'Enter' && e.key !== 'Escape')) return
            e.stopPropagation()
            e.preventDefault()
            cancelled.current = e.key === 'Escape'
            const row = e.currentTarget.previousElementSibling as HTMLButtonElement
            e.currentTarget.blur()
            requestAnimationFrame(() => row.focus({ preventScroll: true }))
          }}
          onBlur={(e) => {
            const name = e.currentTarget.value.trim()
            rename(undefined)
            if (!cancelled.current && name !== editing.initial)
              controls?.run([id], { name, previous: editing.previous })
          }}
        />
      )}
      {controls && !editing && (
        <div className="layer-shortcuts">
          <button
            type="button"
            aria-pressed={!!hidden}
            title={eyeTitle}
            aria-label={eyeTitle + '「' + name + '」'}
            onClick={() => controls.run([id], hidden ? 'show' : 'hide')}
          >
            {hidden ? <EyeOff size={14} /> : <Eye size={14} />}
          </button>
          <button
            type="button"
            aria-pressed={!!locked}
            title={lockTitle}
            aria-label={lockTitle + '「' + name + '」'}
            onClick={() => controls.run([id], locked ? 'unlock' : 'lock')}
          >
            {locked ? <LockKeyhole size={14} /> : <LockKeyholeOpen size={14} />}
          </button>
          <button
            type="button"
            className="layer-more"
            aria-label={name + '的图层操作'}
            title="图层操作"
            aria-haspopup="menu"
            aria-expanded={!!menu}
            onClick={(e) => open(e.currentTarget)}
          >
            <Ellipsis size={16} />
          </button>
        </div>
      )}
      {controls && menu && (
        <CanvasMenu
          label={name + '的图层操作'}
          {...menu}
          items={actions(controls)}
          close={() => show(undefined)}
        />
      )}
    </div>
  )
}
