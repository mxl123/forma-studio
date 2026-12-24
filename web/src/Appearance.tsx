import { memo, useSyncExternalStore } from 'react'
import { Moon, Sun, SunMoon } from 'lucide-react'
import { type Page } from './protoData'
import { assetURL } from './assets'

const modes = {
  dark: { icon: Moon, label: '深色', next: 'light' },
  light: { icon: Sun, label: '浅色', next: 'system' },
  system: { icon: SunMoon, label: '跟随系统', next: 'dark' },
} as const

function subscribe(notify: () => void) {
  window.addEventListener('forma:theme', notify)
  window.addEventListener('storage', notify)
  return () => {
    window.removeEventListener('forma:theme', notify)
    window.removeEventListener('storage', notify)
  }
}
function preference() {
  const mode = document.documentElement.dataset.appearance
  return mode === 'light' || mode === 'system' ? mode : 'dark'
}

export function Appearance() {
  const { icon: Icon, label, next } = modes[useSyncExternalStore(subscribe, preference)]
  const title = '当前外观 · ' + label + '，切换到' + modes[next].label
  return (
    <button
      type="button"
      className="icon appearance"
      title={title}
      aria-label={title}
      onClick={() => window.dispatchEvent(new CustomEvent('forma:theme', { detail: next }))}
    >
      <Icon aria-hidden="true" />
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
