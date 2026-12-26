import { useRef, useState, type ComponentPropsWithRef } from 'react'
import {
  ArrowDown,
  ArrowUp,
  Copy,
  Ellipsis,
  FilePlus2,
  Pencil,
  PenLine,
  Play,
  RectangleVertical,
  Trash2,
} from 'lucide-react'
import { CanvasMenu, type CanvasMenuItem } from './CanvasMenu'
import { useRowSort } from './useRowSort'
import { pageChangeAllowed, type PageChange, type RunPage } from './pageActions'
import type { Page } from './protoData'
import './page-row.css'

type Props = ComponentPropsWithRef<'button'> & {
  page: Page
  index: number
  count: number
  editable: boolean
  designing?: boolean
  run: RunPage
}

export function PageRow({ page, index, count, editable, designing, run, children, ...button }: Props) {
  const [menu, show] = useState<{ x: number; y: number }>()
  const [original, rename] = useState<string>()
  const cancelled = useRef(false)
  const editing = editable && original !== undefined
  const sortable = useRowSort({
    id: page.id,
    label: page.name,
    disabled: !editable || editing || count < 2,
    onDrop: (target, edge) => run(page.id, { target, edge }),
  })
  function startRename() {
    cancelled.current = false
    rename(page.name)
  }
  function open(button: HTMLElement) {
    const rect = button.getBoundingClientRect()
    show({ x: rect.right - 14, y: rect.top + rect.height / 2 })
  }
  function items() {
    const actions: (CanvasMenuItem | null)[] = [
      { label: '打开画板', icon: RectangleVertical, action: () => run(page.id, 'open') },
      { label: '演示此页', icon: Play, action: () => run(page.id, 'play') },
    ]
    if (!editable) return actions
    if (!designing) actions.push({ label: '编辑画板', icon: Pencil, action: () => run(page.id, 'edit') })
    function change(action: PageChange, label: string, icon: CanvasMenuItem['icon']) {
      actions.push({
        label,
        icon,
        action: () => run(page.id, action),
        disabled: !pageChangeAllowed(action, index, count),
        danger: action === 'delete',
      })
    }
    actions.push(null, { label: '重命名', icon: PenLine, action: startRename, shortcut: 'F2' })
    change('duplicate', '复制页面', Copy)
    change('insert', '在下方新建页面', FilePlus2)
    actions.push(null)
    change('up', '页面上移', ArrowUp)
    change('down', '页面下移', ArrowDown)
    actions.push(null)
    change('delete', '删除页面', Trash2)
    return actions
  }
  return (
    <div
      {...sortable.row}
      className="page-row"
      data-menu={menu ? '' : undefined}
      onContextMenu={(e) => {
        if (editing) return
        e.preventDefault()
        e.stopPropagation()
        show({ x: e.clientX, y: e.clientY })
      }}
      onKeyDown={(e) => {
        if (editing || menu || e.nativeEvent.isComposing) return
        const context = e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey)
        if (!context && !(editable && e.key === 'F2')) return
        e.preventDefault()
        e.stopPropagation()
        if (context) open(e.currentTarget)
        else startRename()
      }}
    >
      <button
        type="button"
        {...button}
        {...sortable.handle}
        aria-keyshortcuts={editable ? 'Shift+F10 F2' : 'Shift+F10'}
        tabIndex={editing ? -1 : undefined}
      >
        {children}
      </button>
      {editing ? (
        <input
          className="page-rename"
          aria-label="重命名页面"
          maxLength={80}
          defaultValue={original}
          autoFocus
          onFocus={(e) => e.currentTarget.select()}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing || (e.key !== 'Escape' && e.key !== 'Enter')) return
            e.stopPropagation()
            e.preventDefault()
            cancelled.current = e.key === 'Escape'
            const row = e.currentTarget.previousElementSibling as HTMLButtonElement
            e.currentTarget.blur()
            // The row is hidden until React unmounts the inline input.
            requestAnimationFrame(() => row.focus({ preventScroll: true }))
          }}
          onBlur={(e) => {
            const name = e.currentTarget.value.trim()
            rename(undefined)
            if (!cancelled.current && name && name !== original) run(page.id, { name, previous: original })
          }}
        />
      ) : (
        <button
          type="button"
          className="page-more"
          aria-haspopup="menu"
          aria-expanded={!!menu}
          aria-label={page.name + '的页面操作'}
          title="页面操作"
          onClick={(e) => open(e.currentTarget)}
        >
          <Ellipsis size={16} aria-hidden="true" />
        </button>
      )}
      {menu && (
        <CanvasMenu
          label={page.name + '的页面操作'}
          {...menu}
          items={items()}
          close={() => show(undefined)}
        />
      )}
    </div>
  )
}
