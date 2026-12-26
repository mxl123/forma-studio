import { useEffect, useRef, useState } from 'react'
import {
  ListChecks,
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
import { LayerRow } from './LayerRow'
import type { LayerControls } from './layerActions'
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

type LayerProps = { page: Page; selected?: Layer; choose: (layer: Layer) => void; controls?: LayerControls }
export function LayerList({ page, selected, choose, controls }: LayerProps) {
  const [multi, toggle] = useState(false)
  const selection = new Set(controls?.ids ?? (selected ? [selected.id] : []))
  const lockedGroups = new Set(page.elements.filter((l) => l.locked && l.groupId).map((l) => l.groupId))
  function fixed(layer: Layer) {
    return !!layer.locked || lockedGroups.has(layer.groupId)
  }
  const fixedSelection = page.elements.some((l) => selection.has(l.id) && fixed(l))
  const [filter, search] = useState('')
  const active = useRef<HTMLButtonElement>(null)
  const activeId = selected?.id ?? controls?.ids.at(-1)
  const key = filter.trim().toLowerCase()
  const rows = [...page.elements].reverse().filter((l) => {
    if (!key) return true
    const icon = layerIcon(l)
    return [l.name, l.text, l.icon, l.id, kinds[l.type], icon && iconLabel(icon)].some((t) =>
      t?.toLowerCase().includes(key),
    )
  })
  const order = rows.map((l) => l.id)
  useEffect(() => {
    active.current?.scrollIntoView({ block: 'nearest' })
  }, [activeId, filter])
  return (
    <section className="fp-tree" aria-label="图层列表">
      <div className="fp-nav-heading">
        <Layers size={16} />
        图层
        <small>
          {selection.size > 1 ? selection.size + ' / ' + page.elements.length : page.elements.length}
        </small>
        {controls && (
          <button
            type="button"
            className="layer-multi"
            aria-label="多选图层"
            aria-pressed={multi}
            title={multi ? '退出多选' : '多选图层'}
            onClick={() => toggle(!multi)}
          >
            <ListChecks size={16} />
          </button>
        )}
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
        {rows.map((l, i) => {
          const icon = layerIcon(l)
          const name =
            l.name ||
            l.text?.trim().replace(/\s+/gu, ' ') ||
            (icon && iconLabel(icon)) ||
            l.icon ||
            kinds[l.type]
          const current = selection.has(l.id)
          return (
            <LayerRow
              key={l.id}
              page={page}
              layer={l}
              name={name}
              glyph={icon ? icons[icon] : symbols[l.type]}
              active={activeId === l.id ? active : undefined}
              selected={current}
              multi={multi}
              blockDrag={current ? fixedSelection : fixed(l)}
              controls={controls}
              order={order}
              choose={choose}
              groupStart={!!l.groupId && rows[i - 1]?.groupId !== l.groupId}
              groupEnd={!!l.groupId && rows[i + 1]?.groupId !== l.groupId}
            />
          )
        })}
      </div>
    </section>
  )
}

type Props = LayerProps & { design: Design; run: RunPage; create: () => void }
export function DesignNav({ design, page, selected, run, create, choose, controls }: Props) {
  const active = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    active.current?.scrollIntoView({ block: 'nearest' })
  }, [page.id])
  return (
    <aside className="fp-nav" aria-label="设计导航">
      <div className="fp-nav-heading">
        设计画板<small>{design.pages.length}</small>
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
            data-wire-page={p.id}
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
      <LayerList page={page} key={page.id} selected={selected} choose={choose} controls={controls} />
    </aside>
  )
}
