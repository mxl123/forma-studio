import { useEffect, useRef, useState } from 'react'
import {
  ArrowUpRight,
  Eye,
  Zap,
  CirclePlay,
  Image,
  Layers,
  Plus,
  Search,
  Smile,
  Square,
  SquareDashedMousePointer,
  TextCursorInput,
  Type,
  type LucideIcon,
} from 'lucide-react'
import { icons } from './protoArtboard'
import { iconLabel, type IconName } from './iconCatalog'
import { PageRow } from './PageRow'
import type { RunPage } from './pageActions'
import { Thumbnail } from './Appearance'
import { kinds, type Design, type Page, type Layer, type Kind } from './protoData'

export const symbols: Record<Kind, LucideIcon> = {
  text: Type,
  rect: Square,
  image: Image,
  icon: Smile,
  button: CirclePlay,
  input: TextCursorInput,
  hotspot: SquareDashedMousePointer,
}

function layerIcon(layer: Layer) {
  return layer.type === 'icon' && layer.icon && Object.hasOwn(icons, layer.icon)
    ? (layer.icon as IconName)
    : undefined
}

type LayerProps = { page: Page; selected?: Layer; choose: (layer: Layer) => void }
export function LayerList({ page, selected, choose }: LayerProps) {
  const [filter, search] = useState('')
  const active = useRef<HTMLButtonElement>(null)
  const key = filter.trim().toLowerCase()
  const rows = [...page.elements].reverse().filter((l) => {
    if (!key) return true
    const icon = layerIcon(l)
    return [l.text, l.icon, l.id, kinds[l.type], icon && iconLabel(icon)].some((t) =>
      t?.toLowerCase().includes(key),
    )
  })
  useEffect(() => {
    active.current?.scrollIntoView({ block: 'nearest' })
  }, [selected?.id, filter])
  return (
    <section className="fp-tree" aria-label="图层列表">
      <div className="fp-nav-heading">
        <Layers size={16} />
        图层<small>{page.elements.length}</small>
      </div>
      <label className="fp-search">
        <Search size={15} />
        <input
          type="search"
          aria-label="查找图层"
          placeholder="名称、类型或 ID"
          value={filter}
          onChange={(e) => search(e.target.value)}
        />
      </label>
      <div className="fp-tree-items">
        {!rows.length && <small>{key ? '未找到相关图层' : '在下方工具栏添加组件'}</small>}
        {rows.map((l) => {
          const icon = layerIcon(l)
          const Glyph = icon ? icons[icon] : symbols[l.type]
          const name = l.text || (icon && iconLabel(icon)) || l.icon || kinds[l.type]
          return (
            <button
              key={l.id}
              type="button"
              ref={selected === l ? active : undefined}
              aria-current={selected === l ? 'true' : undefined}
              title={name + ' · ' + l.id}
              onClick={() => choose(l)}
            >
              <Glyph size={15} />
              <span>{name}</span>
              {l.visibleWhen && <Eye aria-label="有显示条件" size={13} />}
              {l.behavior && <Zap aria-label="已绑定交互" size={13} />}
              {l.link && <ArrowUpRight aria-label="页面跳转" size={13} />}
            </button>
          )
        })}
      </div>
    </section>
  )
}

type Props = LayerProps & { design: Design; run: RunPage; create: () => void }
export function DesignNav({ design, page, selected, run, create, choose }: Props) {
  const active = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    active.current?.scrollIntoView({ block: 'nearest' })
  }, [page.id])
  return (
    <aside className="fp-nav" aria-label="设计导航">
      <div className="fp-nav-heading">
        原型页面<small>{design.pages.length}</small>
        <button type="button" title="新建页面" disabled={design.pages.length >= 50} onClick={create}>
          <Plus size={17} />
        </button>
      </div>
      <div className="fp-tree-items fp-nav-pages">
        {design.pages.map((p, i) => (
          <PageRow
            page={p}
            index={i}
            count={design.pages.length}
            run={run}
            editable
            designing
            key={p.id}
            title={p.name}
            ref={page === p ? active : undefined}
            aria-current={page === p ? 'page' : undefined}
            onClick={() => run(p.id, 'open')}
          >
            <Thumbnail page={p} />
            <span>{p.name}</span>
            <small>{String(i + 1).padStart(2, '0')}</small>
          </PageRow>
        ))}
      </div>
      <LayerList page={page} key={page.id} selected={selected} choose={choose} />
    </aside>
  )
}
