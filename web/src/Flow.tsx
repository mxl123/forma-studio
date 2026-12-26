import { useRef, useEffect } from 'react'
import { Workflow, ChevronDown, ArrowRight, ChevronLeft, ChevronRight } from 'lucide-react'
import { kinds, type Page } from './protoData'

export function FlowMenu({ pages, page, focus }: { pages: Page[]; page: Page; focus: (p: Page) => void }) {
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
          <button
            key={layer.id}
            title={layer.id + ' → ' + target.name}
            onClick={() => {
              menu.current!.open = false
              focus(target)
            }}
          >
            <span>{layer.text || layer.icon || kinds[layer.type]}</span>
            <ArrowRight size={14} />
            <span>
              P-{String(index + 1).padStart(2, '0')} {target.name}
            </span>
          </button>
        ))}
      </div>
    </details>
  )
}

// Only draw links that exist in the design. Other routes, including loops
// and backward jumps, stay accessible in the flow menu without crossing pages.
export function Bridge({
  page,
  next,
  scale,
  gap,
  focus,
}: {
  page: Page
  next: Page
  scale: number
  gap: number
  focus: (p: Page) => void
}) {
  const layer = page.elements.find((l) => !l.hidden && l.link === next.id)
  if (!layer) return null
  const start = (layer.y + layer.h / 2 - page.height / 2) * scale
  const label = layer.type === 'button' && layer.text ? layer.text : '跳转'
  return (
    <div className="fp-bridge" style={{ width: gap }}>
      <svg width={gap} height="1" aria-hidden="true">
        <path d={['M', 0, start, 'C', gap * 0.52, start, gap * 0.48, 0, gap - 5, 0].join(' ')} />
        <path d={'M' + (gap - 11) + ' -4l6 4-6 4'} />
        <circle cx={0} cy={start} r={3} />
      </svg>
      {gap >= 50 && (
        <button title={label + ' → ' + next.name} onClick={() => focus(next)}>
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
