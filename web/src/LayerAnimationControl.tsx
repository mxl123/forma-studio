import { lazy, Suspense, useState } from 'react'
import { createPortal } from 'react-dom'
import { ChevronRight, Clapperboard } from 'lucide-react'
import type { Design, Layer, Page } from './protoData'

export type LayerAnimationProps = {
  design: Design
  page: Page
  model: Layer
  changeLayer: (next: Layer) => void
}

const AnimationEditor = lazy(() => import('./AnimationEditor'))

export function LayerAnimationControl(props: LayerAnimationProps) {
  const [open, show] = useState(false)
  const a = props.model.animation
  return (
    <>
      <button className="fx-launch frame-launch" aria-haspopup="dialog" onClick={() => show(true)}>
        <Clapperboard size={17} />
        <span>
          <b>图层动画</b>
          <small>
            {a
              ? (a.trigger === 'enter' ? '入场' : '点击') +
                ' · ' +
                a.frames.length +
                ' 帧 · ' +
                a.duration +
                ' ms'
              : '入场、点击与关键帧'}
          </small>
        </span>
        <ChevronRight size={14} />
      </button>
      {open &&
        createPortal(
          <Suspense fallback={null}>
            <AnimationEditor {...props} close={() => show(false)} />
          </Suspense>,
          document.body,
        )}
    </>
  )
}
