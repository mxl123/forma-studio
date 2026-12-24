import { defaults, type Page } from './protoData.ts'
import { present, visible, type Playback } from './behavior.ts'
import { display, type Logic } from './logic.ts'

function linear(value: number) {
  const c = value / 255
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
}

// Sample the centre of each system control in page coordinates. The sheet
// starts white regardless of workspace theme. Photos retain the light icon
// convention without reading pixels or waiting for image loads.
export function phoneChrome(page: Page, playback: Playback, logic: Logic) {
  function ink(x: number, y: number): 'white' | 'black' {
    let r = 255,
      g = 255,
      b = 255
    for (const l of page.elements) {
      if (x < l.x || x >= l.x + l.w || y < l.y || y >= l.y + l.h) continue
      if (!visible(playback, l) || !display(logic, l).show) continue
      if (l.type === 'image' && l.src) {
        r = g = b = 0
        continue
      }
      const bg = present(playback, l).layer.bg ?? defaults[l.type].bg
      if (!bg) continue
      const alpha = bg.length === 9 ? parseInt(bg.slice(7), 16) / 255 : 1
      r += (parseInt(bg.slice(1, 3), 16) - r) * alpha
      g += (parseInt(bg.slice(3, 5), 16) - g) * alpha
      b += (parseInt(bg.slice(5, 7), 16) - b) * alpha
    }
    // Choose the higher contrast of black and white.
    const luminance = 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b)
    return luminance + 0.05 < Math.sqrt(0.05 * 1.05) ? 'white' : 'black'
  }
  return {
    clock: ink(page.width * 0.11 + 16, 26),
    icons: ink(page.width * 0.928 - 36, 26),
    gesture: ink(page.width / 2, page.height - 11.5),
  }
}
