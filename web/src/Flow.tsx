import { useRef, useEffect } from 'react'
import { Workflow, ChevronDown, ArrowRight, ChevronLeft, ChevronRight, Pencil } from 'lucide-react'
import { kinds, type Layer, type Page } from './protoData'

type LinkEdit = { editLink?: (page: Page, layer: Layer) => void }
export function sourceLabel(layer: Layer) {
  return layer.name || layer.text || kinds[layer.type] + ' · ' + layer.id
}

export function FlowMenu({
  pages,
  page,
  focus,
  editLink,
}: { pages: Page[]; page: Page; focus: (p: Page) => void } & LinkEdit) {
  const menu = useRef<HTMLDetailsElement>(null)
  const destinations = new Map(pages.map((p, i) => [p.id, { page: p, index: i }]))
  const links = page.elements.flatMap((l) => {
    const target = !l.hidden && l.link && destinations.get(l.link)
    return target ? [{ layer: l, ...target }] : []
  })
  useEffect(() => {
    const close = (e: PointerEvent) => {
      if (menu.current && !menu.current.contains(e.target as Node)) menu.current.open = false
    }
    const escape = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && menu.current) menu.current.open = false
    }
    document.addEventListener('pointerdown', close)
    document.addEventListener('keydown', escape)
    return () => {
      document.removeEventListener('pointerdown', close)
      document.removeEventListener('keydown', escape)
    }
  }, [])
  return (
    <details ref={menu} className="fp-flow">
      <summary>
        <Workflow size={16} />
        交互流程 <small>{pages.length} 个画板</small>
        <ChevronDown size={14} />
      </summary>
      <div>
        <b>{page.name}</b>
        <small>{links.length ? '点击图层查看目标画板' : '当前页面还没有设置跳转'}</small>
        {links.map(({ layer, page: target, index }) => (
          <div key={layer.id} className="fp-flow-row">
            <button
              title={layer.id + ' → ' + target.name}
              onClick={() => {
                menu.current!.open = false
                focus(target)
              }}
            >
              <span>{sourceLabel(layer)}</span>
              <ArrowRight size={14} />
              <span>
                P-{String(index + 1).padStart(2, '0')} {target.name}
              </span>
            </button>
            {editLink && !layer.locked && !layer.effect?.bind && (
              <button
                title={'编辑跳转 ' + sourceLabel(layer) + ' → ' + target.name}
                onClick={() => {
                  menu.current!.open = false
                  editLink(page, layer)
                }}
              >
                <Pencil size={14} />
              </button>
            )}
          </div>
        ))}
      </div>
    </details>
  )
}

// Group connections between the same two boards. The source selector and
// flow menu expose every route, including reverse links and loops.
export function Bridge({
  page,
  next,
  scale,
  gap,
  focus,
  editLink,
}: {
  page: Page
  next: Page
  scale: number
  gap: number
  focus: (p: Page) => void
} & LinkEdit) {
  const routes = page.elements.filter((l) => !l.hidden && l.link === next.id)
  const layer = (editLink && routes.find((l) => !l.locked && !l.effect?.bind)) || routes[0]
  if (!layer) return null
  const start = (layer.y + layer.h / 2 - page.height / 2) * scale
  const editable = editLink && !layer.locked && !layer.effect?.bind
  const label =
    routes.length > 1 ? '跳转 ×' + routes.length : layer.type === 'button' && layer.text ? layer.text : '跳转'
  const path = ['M', 0, start, 'C', gap * 0.52, start, gap * 0.48, 0, gap - 5, 0].join(' ')
  function open() {
    if (editable) editLink?.(page, layer)
    else focus(next)
  }
  const title = (editable ? '编辑跳转' : '定位画板') + ' · ' + page.name + ' → ' + next.name
  return (
    <div className="fp-bridge" style={{ width: gap }} onClick={(e) => e.stopPropagation()}>
      <svg width={gap} height="1" aria-hidden="true">
        <path d={path} />
        <path d={'M' + (gap - 11) + ' -4l6 4-6 4'} />
        <circle cx={0} cy={start} r={3} />
        <path d={path} className="fp-bridge-hit" onClick={open}>
          <title>{title}</title>
        </path>
      </svg>
      {gap >= 50 && (
        <button title={title} aria-label={title} onClick={open}>
          <span>{label}</span>
        </button>
      )}
    </div>
  )
}

export function MiniMap({ pages, page, focus }: { pages: Page[]; page: Page; focus: (p: Page) => void }) {
  const active = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    active.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [page.id])
  if (pages.length > 5) {
    const pos = pages.indexOf(page)
    return (
      <nav className="fp-minimap fp-pager" aria-label="画板导航">
        <button title="上一张画板" disabled={!pos} onClick={() => focus(pages[pos - 1])}>
          <ChevronLeft size={16} />
        </button>
        <label title={page.name}>
          {pos + 1} / {pages.length}
          <select
            aria-label="跳转到画板"
            value={page.id}
            onChange={(e) => focus(pages[e.target.selectedIndex])}
          >
            {pages.map((p, i) => (
              <option key={p.id} value={p.id}>
                {i + 1}. {p.name}
              </option>
            ))}
          </select>
        </label>
        <button title="下一张画板" disabled={pos === pages.length - 1} onClick={() => focus(pages[pos + 1])}>
          <ChevronRight size={16} />
        </button>
      </nav>
    )
  }
  return (
    <nav className="fp-minimap" aria-label="画板导航">
      {pages.map((p) => (
        <button
          key={p.id}
          ref={p === page ? active : undefined}
          title={'定位' + p.name}
          aria-current={p === page ? 'page' : undefined}
          onClick={() => focus(p)}
        >
          <i style={{ aspectRatio: p.width / p.height }} />
        </button>
      ))}
    </nav>
  )
}
