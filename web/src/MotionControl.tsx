import type { Layer, Motion } from './protoData'
import { withEffect } from './logicEditorModel'

const motions: Record<Motion['kind'], string> = {
  fade: '淡入淡出',
  left: '向左滑动',
  right: '向右滑动',
  up: '向上滑动',
  down: '向下滑动',
  scale: '缩放',
}

export function MotionControl({
  model,
  compact = false,
  changeLayer,
}: {
  model: Layer
  compact?: boolean
  changeLayer: (layer: Layer, key?: string) => void
}) {
  const motion = model.effect?.transition
  return (
    <div className={compact ? 'fp-wire-motion' : motion ? 'fp-pair' : ''}>
      <label>
        {!compact && (model.link ? '跳转动画' : '转场动效')}
        <select
          aria-label={model.link ? '跳转动画' : '转场动效'}
          title={model.link ? '跳转动画' : '转场动效'}
          value={motion?.kind ?? ''}
          onChange={(e) => {
            const kind = e.target.value as Motion['kind']
            changeLayer(
              withEffect(model, {
                transition: kind ? { kind, duration: motion?.duration ?? 280 } : undefined,
              }),
            )
          }}
        >
          <option value="">无动效</option>
          {Object.entries(motions).map(([id, label]) => (
            <option value={id} key={id}>
              {label}
            </option>
          ))}
        </select>
      </label>
      {motion && (
        <label>
          {!compact && '时长（毫秒）'}
          <input
            type="number"
            aria-label="动画时长（毫秒）"
            title="动画时长，80 到 1200 毫秒"
            min={80}
            max={1200}
            key={motion.duration}
            defaultValue={motion.duration}
            onKeyDown={(e) => {
              if (e.key === 'Enter') e.currentTarget.blur()
            }}
            onBlur={(e) => {
              const field = e.currentTarget
              const duration = field.value
                ? Math.max(80, Math.min(1200, Math.round(field.valueAsNumber)))
                : motion.duration
              field.value = String(duration)
              if (duration !== motion.duration)
                changeLayer(withEffect(model, { transition: { ...motion, duration } }), 'transition')
            }}
          />
          {compact && <span>ms</span>}
        </label>
      )}
    </div>
  )
}
