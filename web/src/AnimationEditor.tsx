import { useRef, useState } from 'react'
import { Play, Plus, Trash2 } from 'lucide-react'
import type { AnimationFrame, LayerAnimation } from './protoData'
import type { LayerAnimationProps } from './LayerAnimationControl'
import { equalDesign } from './canvasMerge'
import {
  easingNames,
  frameLimits,
  insertFrame,
  makeAnimation,
  presetNames,
  timingLimits,
  type Preset,
} from './layerAnimation'
import { Modal, Notice } from './ui'
import { AnimationPreview } from './AnimationPreview'
import './animation-editor.css'

const fields = {
  x: '水平位移 px',
  y: '垂直位移 px',
  scale: '缩放 %',
  rotate: '旋转 °',
  opacity: '不透明度 %',
} as const
const times = { duration: '时长 ms', delay: '延迟 ms', iterations: '播放次数' } as const
type NumberProps = {
  label: string
  value: number
  bounds: readonly [number, number]
  change: (n: number) => void
  locked?: boolean
}
function NumberField({ label, value, bounds: [min, max], change, locked }: NumberProps) {
  return (
    <label>
      {label}
      <input
        type="number"
        aria-label={label}
        min={min}
        max={max}
        disabled={locked}
        defaultValue={value}
        key={value}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur()
        }}
        onBlur={(e) => {
          const field = e.currentTarget
          const n = Number.isFinite(field.valueAsNumber)
            ? Math.min(max, Math.max(min, Math.round(field.valueAsNumber)))
            : value
          field.value = String(n)
          if (n !== value) change(n)
        }}
      />
    </label>
  )
}

export default function AnimationEditor({
  design,
  page,
  model,
  changeLayer,
  close,
}: LayerAnimationProps & { close: () => void }) {
  const [original] = useState(model.animation)
  const [draft, edit] = useState<LayerAnimation>(() => original ?? makeAnimation('rise'))
  const editor = useRef<HTMLDivElement>(null)
  const [cue, locate] = useState<{ index: number; action: 'preview' | 'seek' | 'replay' }>({
    index: 0,
    action: 'preview',
  })
  const index = cue.index
  const select = (index: number) => locate({ index, action: 'seek' })
  const frames = draft.frames
  const current = frames[index]
  const first = index === 0
  const last = index === frames.length - 1
  const blocked = !!model.locked || !equalDesign(original, model.animation)
  const addition = insertFrame(frames, index)
  function update(patch: Partial<LayerAnimation>) {
    select(index)
    edit((old) => ({ ...old, ...patch }))
  }
  function updateFrame(patch: Partial<AnimationFrame>) {
    select(index)
    edit((old) => ({ ...old, frames: old.frames.map((f, i) => (i === index ? { ...f, ...patch } : f)) }))
  }
  function preset(name: Preset) {
    const next = makeAnimation(name)
    if (model.type === 'input') next.trigger = 'enter'
    edit({ ...next, delay: draft.delay })
    locate({ index: 0, action: 'preview' })
  }
  function apply(remove = false) {
    if (blocked) return
    const next = { ...model }
    if (remove) delete next.animation
    else next.animation = draft
    if (!equalDesign(model, next)) changeLayer(next)
    close()
  }
  return (
    <Modal
      title={'图层动画 · ' + (model.name || model.text || model.id)}
      wide
      close={close}
      footer={
        <div className="actions anim-buttons">
          <button
            type="button"
            className="soft anim-replay"
            aria-label="回到预览并播放"
            title="回到预览并播放"
            onClick={() => {
              editor.current?.scrollIntoView({ block: 'start' })
              locate({ index, action: 'replay' })
            }}
          >
            <Play size={16} />
          </button>
          {original && (
            <button type="button" className="plain" disabled={blocked} onClick={() => apply(true)}>
              移除动画
            </button>
          )}
          <button type="button" className="soft" onClick={close}>
            取消
          </button>
          <button type="button" className="primary" disabled={blocked} onClick={() => apply()}>
            应用动画
          </button>
        </div>
      }
    >
      {blocked && <Notice>图层已锁定或动画已被其他人更改，请关闭后重新打开。</Notice>}
      <div className="anim-editor" ref={editor}>
        <AnimationPreview {...{ draft, cue, design, page, id: model.id }} />
        <div className="anim-controls">
          <div className="anim-presets" role="group" aria-label="动画预设">
            {(Object.keys(presetNames) as Preset[]).map((key) => (
              <button type="button" className="soft" key={key} onClick={() => preset(key)}>
                {presetNames[key]}
              </button>
            ))}
          </div>
          <div className="anim-pair">
            <label>
              触发方式
              <select
                value={draft.trigger}
                onChange={(e) => update({ trigger: e.target.value as LayerAnimation['trigger'] })}
              >
                <option value="enter">图层出现时</option>
                {model.type !== 'input' && <option value="tap">点击图层时</option>}
              </select>
            </label>
            <label>
              缓动曲线
              <select
                value={draft.easing}
                onChange={(e) => update({ easing: e.target.value as LayerAnimation['easing'] })}
              >
                {Object.entries(easingNames).map(([key, label]) => (
                  <option value={key} key={key}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
          </div>
          {model.link && draft.trigger === 'tap' && (
            <small>点击会同时跳转。要在下一页看到完整动画，请在目标画板设置入场动画。</small>
          )}
          <div className="anim-grid">
            {(Object.keys(times) as (keyof typeof times)[]).map((key) => (
              <NumberField
                key={key}
                label={times[key]}
                value={draft[key]}
                bounds={timingLimits[key]}
                change={(n) => update({ [key]: n })}
              />
            ))}
          </div>
          <div className="anim-heading">
            <strong>关键帧</strong>
            <button
              disabled={!addition}
              title="在相邻两帧间插入关键帧"
              onClick={() => {
                if (addition) {
                  update({ frames: addition.frames })
                  select(addition.index)
                }
              }}
            >
              <Plus size={14} />
              添加帧
            </button>
            <button
              aria-label="删除所选关键帧"
              title="删除所选关键帧"
              disabled={first || last}
              onClick={() => {
                update({ frames: frames.filter((_, i) => i !== index) })
                select(index - 1)
              }}
            >
              <Trash2 size={15} />
            </button>
          </div>
          <div className="anim-stops" role="group" aria-label="选择关键帧">
            {frames.map((frame, i) => (
              <button
                key={i}
                aria-pressed={index === i}
                aria-label={'第' + (i + 1) + '帧，' + frame.at + '%'}
                onClick={() => select(i)}
              >
                {frame.at}%
              </button>
            ))}
          </div>
          <div className="anim-grid" key={index}>
            <NumberField
              label="时间点 %"
              value={current.at}
              bounds={
                first || last
                  ? [current.at, current.at]
                  : [frames[index - 1].at + 1, frames[index + 1].at - 1]
              }
              locked={first || last}
              change={(at) => updateFrame({ at })}
            />
            {(Object.keys(fields) as (keyof typeof fields)[]).map((key) => (
              <NumberField
                key={key}
                label={fields[key]}
                value={current[key]}
                bounds={frameLimits[key]}
                locked={last}
                change={(n) => updateFrame({ [key]: n })}
              />
            ))}
          </div>
          <small>位移相对画板中的原位置。末帧回到设计稿的静态样式。</small>
        </div>
      </div>
    </Modal>
  )
}
