import { memo, useLayoutEffect, useRef, useState } from 'react'
import { ChevronsLeftRight } from 'lucide-react'
import { Artboard } from './protoArtboard'
import { createPlayback } from './behavior'
import { createLogic } from './logic'
import type { Detail } from './core'
import type { Design, Page } from './protoData'

const noop = () => {}
// Compare the same initial state at one common scale. Never run effects,
// connectors, animation or gestures in the reference frames.
const Board = memo(function Board({ design, page, scale }: { design: Design; page: Page; scale: number }) {
  return (
    <div className="guide-board fp-mode-review" inert>
      <Artboard
        page={page}
        scale={scale}
        mode="review"
        tool="pan"
        pins={[]}
        showLinks={false}
        choose={noop}
        playback={createPlayback(design)}
        busy={false}
        logic={createLogic(design)}
        input={noop}
        wiring={false}
        trigger={noop}
        addPin={noop}
        openPin={noop}
      />
    </div>
  )
})
export function GuideComparison({
  past,
  now,
  initialPage,
}: {
  past: Detail
  now: Detail
  initialPage: string
}) {
  const options = new Map([...past.design.pages, ...now.design.pages].map((p) => [p.id, p.name]))
  const [current, setPage] = useState(initialPage)
  const id = options.has(current) ? current : now.design.pages[0].id
  const before = past.design.pages.find((p) => p.id === id)
  const after = now.design.pages.find((p) => p.id === id)
  const [split, move] = useState(50)
  const stage = useRef<HTMLDivElement>(null)
  const [{ w, h }, measure] = useState({ w: 0, h: 0 })
  useLayoutEffect(() => {
    const ro = new ResizeObserver(([{ contentRect: r }]) => measure({ w: r.width, h: r.height }))
    ro.observe(stage.current!)
    return () => ro.disconnect()
  }, [])
  const width = Math.max(before?.width ?? 0, after?.width ?? 0)
  const height = Math.max(before?.height ?? 0, after?.height ?? 0)
  const scale = Math.min(w / width, h / height, 1)
  const both = before && after
  return (
    <div className="guide-compare">
      <select
        aria-label="对照画板"
        value={id}
        onChange={(e) => {
          setPage(e.target.value)
          move(50)
        }}
      >
        {Array.from(options, ([key, name]) => (
          <option key={key} value={key}>
            {name}
          </option>
        ))}
      </select>
      <div className="guide-stage fp-root" ref={stage}>
        {scale > 0 && (
          <div className="guide-frames" style={{ width: scale * width, height: scale * height }}>
            {after && <Board design={now.design} page={after} scale={scale} />}
            {before && (
              <div
                className="guide-cut"
                style={{ clipPath: both ? 'inset(0 ' + (100 - split) + '% 0 0)' : undefined }}
              >
                <Board design={past.design} page={before} scale={scale} />
              </div>
            )}
            {both && (
              <>
                <div className="guide-line" style={{ left: split + '%' }}>
                  <ChevronsLeftRight aria-hidden size={20} />
                </div>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={split}
                  onChange={(e) => move(Number(e.target.value))}
                  aria-label="拖动对比原型与 UI 稿"
                  aria-valuetext={'原型 ' + split + '%，UI 稿 ' + (100 - split) + '%'}
                />
              </>
            )}
          </div>
        )}
      </div>
      {both ? (
        <div className="guide-legend">
          <button className="soft" onClick={() => move(100)}>
            原型 v{past.version}
          </button>
          <button onClick={() => move(50)}>居中</button>
          <button className="soft" onClick={() => move(0)}>
            当前 UI 稿
          </button>
        </div>
      ) : (
        <p className="muted">{before ? '当前 UI 稿已移除此画板。' : '此画板为新增，原型中没有对应页面。'}</p>
      )}
    </div>
  )
}
