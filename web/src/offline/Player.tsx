import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { ArrowLeft, ChevronUp, Ellipsis, Eye, Maximize, Minimize, RotateCcw } from 'lucide-react'
import { Artboard } from '../protoArtboard'
import { activate, createPlayback } from '../behavior'
import { createLogic, input, step } from '../logic'
import { captureMotion } from '../motion'
import { exitScreen, fullscreenElement, fullscreenRequest, requestScreen } from '../fullscreen'
import type { Layer } from '../protoData'
import { rasterImage, unpackShow } from './format'
import '../prototype.css'
import '../interaction.css'
import '../prototypeLogic.css'
import './player.css'

const container = document.getElementById('show')!
const model = document.getElementById('model')!
const { title, design, version, overlay } = unpackShow(JSON.parse(model.textContent!))
model.remove()
document.title = title + ' · ' + version
const { pages } = design
const canExpand = !!fullscreenRequest(container)

function Player() {
  const [page, setPage] = useState(pages[0])
  const [trail, setTrail] = useState<string[]>([])
  const [playback, setPlayback] = useState(() => createPlayback(design))
  const [logic, setLogic] = useState(() => createLogic(design))
  const [scale, zoom] = useState(1)
  const [session, restart] = useState(0)
  const [links, toggleLinks] = useState(false)
  const [tools, setTools] = useState(!matchMedia('(pointer: coarse), (max-width: 720px)').matches)
  const [expanded, setExpanded] = useState(false)
  const [message, notify] = useState('')
  const stage = useRef<HTMLDivElement>(null)
  const action = useRef<ReturnType<typeof captureMotion>>(undefined)
  const cancel = useRef<(() => void) | undefined>(undefined)
  useLayoutEffect(() => {
    const el = stage.current!
    function fit() {
      zoom(Math.min(el.clientWidth / page.width, el.clientHeight / page.height))
    }
    fit()
    const observer = new ResizeObserver(fit)
    observer.observe(el)
    return () => observer.disconnect()
  }, [page])
  useLayoutEffect(() => {
    if (!action.current) return
    cancel.current = action.current()
    action.current = undefined
  })
  useEffect(() => {
    if (!message) return
    const timer = setTimeout(() => notify(''), 3000)
    return () => clearTimeout(timer)
  }, [message])
  useEffect(() => {
    const sync = () => setExpanded(fullscreenElement(document) === container)
    const escape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setTools(true)
    }
    document.addEventListener('fullscreenchange', sync)
    document.addEventListener('webkitfullscreenchange', sync)
    document.addEventListener('keydown', escape)
    return () => {
      cancel.current?.()
      document.removeEventListener('fullscreenchange', sync)
      document.removeEventListener('webkitfullscreenchange', sync)
      document.removeEventListener('keydown', escape)
    }
  }, [])
  function go(id: string, back = false) {
    const target = pages.find((p) => p.id === id)
    if (!target || target === page) return
    setTrail(back ? trail.slice(0, -1) : [...trail.slice(-99), page.id])
    setPage(target)
    notify('')
  }
  function reset() {
    cancel.current?.()
    setPlayback(createPlayback(design))
    setLogic(createLogic(design))
    setTrail([])
    setPage(pages[0])
    restart((n) => n + 1)
    notify('')
  }
  function trigger(layer: Layer) {
    if (layer.effect?.request) {
      notify('离线演示不执行接口请求，请在项目中联调。')
      return
    }
    const choice = activate(playback, layer)
    if (!choice.allowed) return notify(choice.message || '当前无法执行该操作')
    const result = step(logic, layer)
    if (!result.allowed) return notify(result.message || '当前无法执行该操作')
    cancel.current?.()
    action.current = captureMotion(stage.current, layer.effect?.transition)
    setLogic(result.logic)
    setPlayback(choice.playback)
    notify(layer.behavior?.kind === 'submit' && !layer.link ? '已在本次演示中保存' : '')
    if (layer.link) go(layer.link)
  }
  return (
    <div className="fp-root fp-mode-play">
      {tools ? (
        <nav aria-label="演示工具">
          <strong>
            {title} · {version}
          </strong>
          <button
            title="上一步"
            aria-label="上一步"
            disabled={!trail.length}
            onClick={() => go(trail.at(-1)!, true)}
          >
            <ArrowLeft />
          </button>
          <select
            aria-label="切换画板"
            value={page.id}
            onChange={(e) => {
              cancel.current?.()
              go(e.target.value)
            }}
          >
            {pages.map((p, i) => (
              <option key={p.id} value={p.id}>
                {i + 1}. {p.name}
              </option>
            ))}
          </select>
          <button title="从头演示" aria-label="从头演示" onClick={reset}>
            <RotateCcw />
          </button>
          <button
            title="显示可点击区域"
            aria-label="显示可点击区域"
            aria-pressed={links}
            onClick={() => toggleLinks(!links)}
          >
            <Eye />
          </button>
          {canExpand && (
            <button
              title={expanded ? '退出全屏' : '全屏'}
              aria-label={expanded ? '退出全屏' : '全屏'}
              onClick={async () => {
                if (expanded) await exitScreen(container)
                else if (await requestScreen(container)) setTools(false)
                else notify('当前浏览器未允许全屏')
              }}
            >
              {expanded ? <Minimize /> : <Maximize />}
            </button>
          )}
          <button title="收起演示工具" aria-label="收起演示工具" onClick={() => setTools(false)}>
            <ChevronUp />
          </button>
        </nav>
      ) : (
        <button className="show-tools" aria-label="显示演示工具" onClick={() => setTools(true)}>
          <Ellipsis />
        </button>
      )}
      <div className="show-stage" ref={stage}>
        <Artboard
          key={page.id + '/' + session}
          page={page}
          scale={scale}
          mode="play"
          tool="select"
          pins={[]}
          showLinks={links}
          playback={playback}
          logic={logic}
          busy={false}
          wiring={false}
          choose={() => {}}
          addPin={() => {}}
          openPin={() => {}}
          frameless
          input={(layer, value) => setLogic((prior) => input(prior, layer, value))}
          trigger={trigger}
        />
      </div>
      {overlay && rasterImage.test(overlay) && (
        <div
          aria-hidden="true"
          className="show-overlay"
          style={{ backgroundImage: 'url(' + overlay + ')' }}
        />
      )}
      {message && (
        <div className="show-message" role="status">
          {message}
        </div>
      )}
    </div>
  )
}

createRoot(container).render(<Player />)
