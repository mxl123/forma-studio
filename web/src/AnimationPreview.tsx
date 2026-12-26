import { memo, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Pause, Play } from 'lucide-react'
import { createPlayback } from './behavior'
import { createLogic } from './logic'
import { Artboard } from './protoArtboard'
import { animationLength, frameTime, startAnimation } from './layerAnimation'
import type { Design, LayerAnimation, Page } from './protoData'

type Stage = { design: Design; page: Page; id: string }
const noop = () => {}
const PreviewBoard = memo(function PreviewBoard({ design, page, id }: Stage) {
  const box = useRef<HTMLDivElement>(null)
  const [scale, fit] = useState(1)
  const logic = useMemo(() => createLogic(design), [design])
  const playback = useMemo(() => createPlayback(design), [design])
  useLayoutEffect(() => {
    const ro = new ResizeObserver(([{ contentRect: r }]) =>
      fit(Math.min(r.width / page.width, r.height / page.height, 1)),
    )
    ro.observe(box.current!)
    return () => ro.disconnect()
  }, [page.width, page.height])
  return (
    <div ref={box} className="anim-stage fp-root fp-mode-review" inert>
      <Artboard
        mode="review"
        page={page}
        tool="pan"
        pins={[]}
        scale={scale}
        selected={id}
        showLinks={false}
        input={noop}
        trigger={noop}
        addPin={noop}
        openPin={noop}
        busy={false}
        choose={noop}
        wiring={false}
        logic={logic}
        playback={playback}
      />
    </div>
  )
})

type PreviewProps = Stage & {
  draft: LayerAnimation
  cue: { index: number; action: 'preview' | 'seek' | 'replay' }
}
export function AnimationPreview({ draft, cue, design, page, id }: PreviewProps) {
  const stage = useRef<HTMLDivElement>(null)
  const tracks = useRef<Animation[]>([])
  const [playing, play] = useState(false)
  const [position, seek] = useState(0)
  const [available, support] = useState(true)
  const [total, length] = useState(animationLength(draft))
  const [count, layers] = useState(0)
  // Use the same renderer and timing function as presentation. Scrubbing never
  // navigates away, mutates app state or invokes a connector.
  useLayoutEffect(() => {
    const list: Animation[] = []
    const entries = new Map(page.elements.map((l) => [l.id, l.id === id ? draft : l.animation]))
    let end = animationLength(draft)
    let found = false
    for (const el of stage.current!.querySelectorAll<HTMLElement>('.fp-layer[data-layer]')) {
      const key = el.dataset.layer!
      const anim = entries.get(key)
      if (!anim || !el.animate || (key !== id && (draft.trigger === 'tap' || anim.trigger !== 'enter')))
        continue
      const run = startAnimation(el, anim)
      end = Math.max(end, animationLength(anim))
      if (key === id) found = true
      list.push(run)
    }
    // A transparent first keyframe would leave the whole preview empty.
    // Start on the resting design when the viewer requests less motion.
    const auto =
      found &&
      (cue.action === 'replay' ||
        (cue.action === 'preview' && !matchMedia('(prefers-reduced-motion: reduce)').matches))
    const ms = auto ? 0 : cue.action === 'seek' ? frameTime(draft, cue.index) : end
    if (!auto)
      for (const run of list) {
        run.pause()
        run.currentTime = ms
      }
    tracks.current = list
    support(found)
    length(end)
    layers(list.length)
    seek(ms)
    play(auto)
    return () => {
      for (const run of list) run.cancel()
      tracks.current = []
    }
  }, [draft, page, id, cue, design])
  useLayoutEffect(() => {
    if (!playing || !tracks.current.length) return
    const list = tracks.current
    const clock = list.reduce((a, b) =>
      Number(a.effect?.getComputedTiming().endTime) > Number(b.effect?.getComputedTiming().endTime) ? a : b,
    )
    let token = 0
    function sample() {
      const t = Number(clock.currentTime ?? 0)
      seek(Math.min(total, Math.round(t)))
      if (clock.playState === 'finished') {
        play(false)
        return
      }
      token = requestAnimationFrame(sample)
    }
    token = requestAnimationFrame(sample)
    return () => cancelAnimationFrame(token)
  }, [playing, total, cue, draft, page, id, design])
  function scrub(t: number) {
    play(false)
    for (const r of tracks.current) {
      r.pause()
      r.currentTime = t
    }
    seek(t)
  }
  function toggle() {
    if (playing) return scrub(position)
    for (const r of tracks.current) {
      r.currentTime = 0
      r.play()
    }
    play(true)
  }
  return (
    <div className="anim-preview" ref={stage}>
      <PreviewBoard design={design} page={page} id={id} />
      <div className="anim-transport">
        <button
          className="soft"
          type="button"
          aria-label={playing ? '暂停预览' : '从头预览'}
          disabled={!available}
          onClick={toggle}
        >
          {playing ? <Pause size={16} /> : <Play size={16} />}
        </button>
        <input
          disabled={!available}
          type="range"
          aria-label="动画预览时间"
          min={0}
          max={total}
          value={position}
          aria-valuetext={position + ' 毫秒'}
          onChange={(e) => scrub(e.target.valueAsNumber)}
        />
        <output>
          {(position / 1000).toFixed(2)} / {(total / 1000).toFixed(2)} s
        </output>
      </div>
      <small>
        {!available
          ? '当前图层不可见或浏览器不支持预览。'
          : draft.trigger === 'tap'
            ? '只预览选中图层的点击动画。'
            : '同步预览 ' + count + ' 个图层的入场动画。'}
      </small>
    </div>
  )
}
