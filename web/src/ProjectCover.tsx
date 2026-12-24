import { memo, type CSSProperties } from 'react'
import { Monitor, Smartphone, TabletSmartphone } from 'lucide-react'
import { assetURL } from './assets'
import { createPlayback, present, visible } from './behavior'
import { createLogic, display, inputValue } from './logic'
import { icons } from './protoArtboard'
import { defaults, type Design, type Device, type Layer } from './protoData'
import './project-cover.css'

type Props = {
  design?: Design
  kind: Device
  title: string
  projectId?: string
}

const devices = { app: Smartphone, h5: TabletSmartphone, web: Monitor }
const tones = ['#667da0', '#99735b', '#668878', '#896f98', '#a9666a', '#58808b']

// On the home page there is no current project in the URL. Keep each
// asset scoped to its own card instead of changing the editor's URL policy.
function coverImage(src?: string, projectId?: string) {
  const owner = src?.match(/^\/api\/projects\/([\w-]{1,64})\/assets\/[\w-]{1,64}$/)
  if (owner) return owner[1] === projectId ? src : undefined
  return src?.startsWith('/api/') ? undefined : assetURL(src)
}

// Use board-relative units so resizing a project grid needs no observers.
// A preview never mounts live controls, plays events or contacts connectors.
function preview(design: Design, projectId?: string) {
  const logic = createLogic(design)
  const groups = createPlayback(design)
  return design.pages
    .slice(0, 3)
    .map((page) => {
      const unit = (n: number) => (n * 100) / page.width + 'cqw'
      const layers = page.elements.map((layer) => {
        if (
          layer.hidden ||
          layer.type === 'hotspot' ||
          layer.x >= page.width ||
          layer.y >= page.height ||
          !visible(groups, layer)
        )
          return null
        const state = display(logic, layer)
        if (!state.show) return null
        const view = present(groups, layer)
        const l: Layer = { ...defaults[layer.type], ...view.layer }
        const text = state.text ?? l.text
        const image = l.type === 'image' && coverImage(l.src, projectId)
        if ((l.type === 'image' && !image) || (l.type === 'text' && !text?.trim() && !l.bg)) return null
        // A plain paper layer alone should still get an empty-project cover.
        if (
          layer === page.elements[0] &&
          l.type === 'rect' &&
          /^#ffffff(ff)?$/i.test(l.bg ?? '') &&
          l.x === 0 &&
          l.y === 0 &&
          l.w >= page.width &&
          l.h >= page.height
        )
          return null
        const Glyph = icons[l.icon as keyof typeof icons] ?? icons.Heart
        const style: CSSProperties = {
          left: unit(l.x),
          top: unit(l.y),
          width: unit(l.w),
          height: unit(l.h),
          backgroundColor: l.bg,
          color: l.color,
          opacity: view.disabled || !state.enabled ? 0.45 : 1,
          borderRadius: unit(l.radius ?? 0),
          paddingInline: l.type === 'input' ? unit(14) : undefined,
          fontSize: unit(l.size ?? 16),
          fontWeight: l.weight ?? 400,
          textAlign: l.align ?? 'left',
          justifyContent:
            l.type === 'icon' || l.align === 'center' ? 'center' : l.align === 'right' ? 'end' : 'start',
        }
        return (
          <span key={l.id} style={style} className="pc-layer">
            {l.type === 'icon' && <Glyph fill={l.icon === 'Star' ? 'currentColor' : 'none'} />}
            {image && <img src={image} alt="" loading="lazy" decoding="async" draggable={false} />}
            {image && l.shade && <span className="pc-shade" />}
            {(l.type === 'text' || l.type === 'button') && text}
            {l.type === 'input' && (inputValue(logic, l) || text)}
          </span>
        )
      })
      return { page, layers, ratio: page.width / page.height }
    })
    .filter(({ layers }) => layers.some(Boolean))
}

export const ProjectCover = memo(function ProjectCover({ design, kind, title, projectId }: Props) {
  const pages = design ? preview(design, projectId) : []
  const Device = devices[kind]
  const seed = Array.from(projectId || title).reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 0)
  // Fit every board at the same height, with 3% between adjacent sheets.
  const totalRatio = pages.reduce((sum, p) => sum + p.ratio, 0)
  const available = 86 - 3 * (pages.length - 1)
  return (
    <span
      className="pc-cover"
      aria-hidden="true"
      style={{ '--pc-tone': tones[seed % tones.length] } as CSSProperties}
    >
      {pages.length ? (
        pages.map(({ page, layers, ratio }) => (
          <span
            key={page.id}
            className="pc-sheet"
            data-device={page.device}
            style={{
              width: `min(${ratio * 82}cqh, ${(ratio * available) / totalRatio}cqw)`,
              aspectRatio: String(ratio),
            }}
          >
            {layers}
          </span>
        ))
      ) : (
        <span className="pc-empty">
          <Device />
        </span>
      )}
    </span>
  )
})
