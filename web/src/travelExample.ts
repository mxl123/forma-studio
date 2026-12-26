import { makePrototype, type Page, type LayerAnimation } from './protoData.ts'
import { frame, makeAnimation } from './layerAnimation.ts'

// Sample motion stays local to the demo. Blank projects and ordinary
// templates do not acquire animations just by opening them.
export function travelDesign() {
  const design = makePrototype('app')
  const [home, detail, saved] = design.pages
  function apply(page: Page, ids: string[], motion: LayerAnimation) {
    for (const layer of page.elements) if (ids.includes(layer.id)) layer.animation = motion
  }
  function rise(page: Page, ids: string[], delay: number, distance = 14) {
    apply(page, ids, {
      ...makeAnimation('rise'),
      delay,
      duration: 460,
      frames: [frame(0, { y: distance, opacity: 0 }), frame(100)],
    })
  }
  rise(home, ['title'], 0, 9)
  rise(home, ['lake'], 60)
  rise(home, ['pin', 'location'], 130, 10)
  apply(home, ['arrow'], { ...makeAnimation('pop'), delay: 200 })
  rise(home, ['coast', 'coast-name', 'coast-info'], 150)
  rise(home, ['kyoto', 'kyoto-name', 'kyoto-info'], 230)
  const link = home.elements.find((l) => l.id === 'details')
  if (link) link.effect = { transition: { kind: 'left', duration: 300 } }
  rise(detail, ['title', 'rating'], 90)
  apply(detail, ['star'], { ...makeAnimation('spin'), delay: 160, duration: 580 })
  rise(detail, ['pin', 'region'], 160, 8)
  rise(detail, ['collect'], 250, 12)
  rise(saved, ['title', 'count'], 0)
  for (let i = 0; i < 3; i++) rise(saved, ['title' + i, 'country' + i], 80 + 80 * i, 10)
  apply(saved, ['heart1', 'heart2'], {
    ...makeAnimation('pulse'),
    duration: 460,
    frames: [
      frame(0),
      frame(28, { scale: 82, rotate: -9 }),
      frame(62, { scale: 118, rotate: 6 }),
      frame(100),
    ],
  })
  for (const layer of saved.elements) {
    if (layer.animation?.trigger === 'tap') {
      Object.assign(layer, {
        x: 307,
        y: layer.y - 2,
        w: 44,
        h: 44,
        radius: 22,
        text: layer.id === 'heart1' ? '阿马尔菲海岸收藏动效' : '京都收藏动效',
      })
    }
  }
  return design
}
