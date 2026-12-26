import type { AnimationFrame, LayerAnimation } from './protoData'

export const frameLimits = {
  x: [-3000, 3000],
  y: [-3000, 3000],
  scale: [1, 300],
  rotate: [-1080, 1080],
  opacity: [0, 100],
} as const
export const timingLimits = { duration: [160, 10000], delay: [0, 5000], iterations: [1, 3] } as const
export const easingNames = {
  linear: '匀速',
  'ease-in': '加速',
  'ease-out': '减速',
  'ease-in-out': '缓入缓出',
} as const
export const presetNames = {
  rise: '上浮',
  fade: '淡入',
  pop: '弹出',
  spin: '旋入',
  pulse: '轻按',
  shake: '摇动',
} as const
export type Preset = keyof typeof presetNames
export function frame(at: number, values: Partial<Omit<AnimationFrame, 'at'>> = {}): AnimationFrame {
  return { at, x: 0, y: 0, rotate: 0, scale: 100, opacity: 100, ...values }
}
export function makeAnimation(preset: Preset): LayerAnimation {
  const common: LayerAnimation = {
    trigger: 'enter',
    duration: 480,
    delay: 0,
    iterations: 1,
    easing: 'ease-out',
    frames: [],
  }
  let frames: AnimationFrame[]
  switch (preset) {
    case 'fade':
      frames = [frame(0, { opacity: 0 })]
      break
    case 'rise':
      frames = [frame(0, { y: 28, opacity: 0 })]
      break
    case 'pop':
      frames = [frame(0, { opacity: 0, scale: 68 }), frame(65, { scale: 107 }), frame(85, { scale: 98 })]
      break
    case 'spin':
      frames = [frame(0, { rotate: -170, opacity: 0, scale: 55 }), frame(78, { rotate: 8 })]
      common.duration = 680
      break
    case 'pulse':
      frames = [frame(0), frame(40, { scale: 93 }), frame(78, { scale: 103 })]
      common.trigger = 'tap'
      common.duration = 320
      break
    case 'shake':
      frames = [
        frame(0),
        frame(18, { x: -7 }),
        frame(38, { x: 6 }),
        frame(58, { x: -4 }),
        frame(78, { x: 2 }),
      ]
      common.trigger = 'tap'
      common.easing = 'ease-in-out'
      break
  }
  return { ...common, frames: [...frames, frame(100)] }
}

// Insert between the selected stop and its neighbour, keeping the sequence
// strictly increasing. End properties are the authored, static layer.
export function insertFrame(frames: AnimationFrame[], index: number) {
  if (frames.length >= 12 || !frames[index]) return
  const i = Math.min(index, frames.length - 2)
  const a = frames[i],
    b = frames[i + 1]
  if (b.at - a.at < 2) return
  const middle = frame(Math.floor((a.at + b.at) / 2))
  const t = (middle.at - a.at) / (b.at - a.at)
  for (const key of Object.keys(frameLimits) as (keyof typeof frameLimits)[])
    middle[key] = Math.round(a[key] + (b[key] - a[key]) * t)
  return { index: i + 1, frames: [...frames.slice(0, i + 1), middle, ...frames.slice(i + 1)] }
}

export function animationLength(a: LayerAnimation) {
  return a.delay + a.duration * a.iterations
}
export function frameTime(a: LayerAnimation, index: number) {
  // At a loop boundary the first keyframe of the next cycle is active.
  if (index === a.frames.length - 1) return animationLength(a)
  return a.delay + (a.duration * a.frames[index].at) / 100
}
export function keyframes(a: LayerAnimation) {
  // Put the easing on each segment. Timeline offsets are real percentages
  // of elapsed time, including for non-linear animations.
  return a.frames.map((f) => ({
    offset: f.at / 100,
    transform:
      'translate(' + f.x + 'px, ' + f.y + 'px) rotate(' + f.rotate + 'deg) scale(' + f.scale / 100 + ')',
    opacity: f.opacity / 100,
    easing: a.easing,
  }))
}
export function startAnimation(target: HTMLElement, a: LayerAnimation) {
  return target.animate(keyframes(a), {
    id: 'forma-layer',
    delay: a.delay,
    duration: a.duration,
    iterations: a.iterations,
    fill: 'backwards',
  })
}
const active = new WeakMap<HTMLElement, Animation>()
export function playLayer(target: HTMLElement, a: LayerAnimation) {
  active.get(target)?.cancel()
  if (!target.animate || matchMedia('(prefers-reduced-motion: reduce)').matches) return
  const run = startAnimation(target, a)
  active.set(target, run)
  return () => {
    if (active.get(target) === run) {
      run.cancel()
      active.delete(target)
    }
  }
}
