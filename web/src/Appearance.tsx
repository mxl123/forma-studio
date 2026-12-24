import { memo, useState } from 'react'
import { Moon, Sun, SunMoon } from 'lucide-react'
import { type Page } from './protoData'
import { assetURL } from './assets'

const modes = ['system', 'light', 'dark']
const labels = ['跟随系统', '浅色', '深色']
const prefersDark = matchMedia('(prefers-color-scheme: dark)')
let choice = 0
try {
  choice = Math.max(0, modes.indexOf(localStorage.getItem('forma:theme') || ''))
} catch {}
function apply() {
  document.documentElement.dataset.theme =
    choice === 0 ? (prefersDark.matches ? 'dark' : 'light') : modes[choice]
}
apply()
prefersDark.addEventListener('change', apply)
export function Appearance() {
  const [index, set] = useState(choice)
  const Icon = [SunMoon, Sun, Moon][index]
  return (
    <button
      className="icon appearance"
      title={'当前外观 · ' + labels[index] + '，切换到' + labels[(index + 1) % 3]}
      onClick={() => {
        choice = (index + 1) % 3
        try {
          localStorage.setItem('forma:theme', modes[choice])
        } catch {}
        apply()
        set(choice)
      }}
    >
      <Icon />
    </button>
  )
}

export const Thumbnail = memo(function Thumbnail({ page: p }: { page: Page }) {
  const wide = p.width > p.height
  const scale = Math.min(44 / p.width, 60 / p.height)
  return (
    <span className="thumb-box" aria-hidden>
      <span
        className="thumb"
        style={{ width: p.width * scale, height: p.height * scale, borderRadius: wide ? 3 : 5 }}
      >
        {p.elements
          .filter((l) => !l.hidden)
          .slice(0, 60)
          .map((l) => {
            if (l.type === 'hotspot') return null
            const src = l.type === 'image' ? assetURL(l.src) : undefined
            const text = l.type === 'text' || l.type === 'icon'
            const h = text ? Math.min(1.4, l.h * scale) : l.h * scale
            return (
              <i
                key={l.id}
                style={{
                  left: l.x * scale,
                  top: (l.y + (text ? l.h / 2 : 0)) * scale,
                  width: l.w * scale,
                  height: h,
                  borderRadius: (l.radius ?? 0) * scale,
                  backgroundColor: l.bg || (text ? l.color || '#596579' : '#e6eaf1'),
                  opacity: text ? 0.65 : 1,
                }}
              >
                {src && <img loading="lazy" src={src} alt="" />}
              </i>
            )
          })}
      </span>
    </span>
  )
})
