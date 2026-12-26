import type { Motion } from './protoData'

const movement: Record<Motion['kind'], string> = {
  left: 'translateX(100%)',
  right: 'translateX(-100%)',
  up: 'translateY(100%)',
  down: 'translateY(-100%)',
  scale: 'scale(.92)',
  fade: 'none',
}

// Snapshot only the outgoing art. Keep the frame, zoom transform, focus and
// controls live. For a state change, animate just the layers that changed.
export function captureMotion(stage: HTMLElement | null, motion?: Motion) {
  const origin = stage?.querySelector<HTMLElement>('.fp-sheet')
  const art = origin?.querySelector<HTMLElement>('.fp-art')
  if (!stage || !art || !motion || !art.animate || matchMedia('(prefers-reduced-motion: reduce)').matches)
    return
  const before = art.cloneNode(true) as HTMLElement
  const previous = origin?.dataset.page
  const start = movement[motion.kind]
  return () => {
    const current = stage.querySelector<HTMLElement>('.fp-sheet')
    const target = current?.querySelector<HTMLElement>('.fp-art')
    if (!target || !current) return
    const runs: Animation[] = []
    const stale: HTMLElement[] = []
    function animate(el: HTMLElement, out: boolean, full = false) {
      if (!out && !full && el.getAnimations?.().some((a) => a.id === 'forma-layer')) return
      const frames = [
        {
          opacity: 0,
          transform: (full ? start : start.replace('100%', '18%')).replace(/-?\d+%/, (pct) =>
            out ? -parseInt(pct) + '%' : pct,
          ),
        },
        { opacity: 1, transform: 'none' },
      ]
      if (out) {
        el.inert = true
        el.setAttribute('aria-hidden', 'true')
        el.style.pointerEvents = 'none'
        stale.push(el)
      }
      runs.push(
        el.animate(out ? frames.reverse() : frames, {
          duration: motion!.duration,
          easing: 'cubic-bezier(.22,.72,.25,1)',
          fill: 'both',
        }),
      )
    }
    if (current.dataset.page !== previous) {
      const mask = target.parentElement!
      const ghost = mask.cloneNode(false) as HTMLElement
      ghost.append(before)
      // Match the incoming frame without resizing its live content.
      before.style.transform =
        'scale(' +
        mask.clientWidth / parseFloat(before.style.width) +
        ',' +
        mask.clientHeight / parseFloat(before.style.height) +
        ')'
      current.insertBefore(ghost, mask)
      animate(ghost, true, true)
      animate(mask, false, true)
    } else {
      const layers = (node: HTMLElement) =>
        new Map(
          Array.from(node.querySelectorAll<HTMLElement>('[data-layer]'), (el) => [el.dataset.layer!, el]),
        )
      const old = layers(before),
        live = layers(target)
      for (const [id, el] of old) {
        const next = live.get(id)
        if (!next || (next.textContent !== el.textContent && !el.querySelector('input'))) {
          target.append(el)
          animate(el, true)
          if (next) animate(next, false)
        }
      }
      for (const [id, el] of live) if (!old.has(id)) animate(el, false)
    }
    const clean = () => {
      for (const el of stale) el.remove()
      for (const run of runs) run.cancel()
    }
    Promise.allSettled(runs.map((run) => run.finished)).then(clean)
    return clean
  }
}
