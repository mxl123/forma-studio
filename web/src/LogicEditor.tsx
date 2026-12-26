import { canvasBytes } from './canvasBytes'
import { useMemo, useState } from 'react'
import { ChevronRight, RotateCcw, SlidersHorizontal } from 'lucide-react'
import { equalDesign, mergeCanvas } from './canvasMerge'
import { validateLogic } from './logic'
import type { StatePreview } from './previewStates'
import { connectorIssue, patchLayer, withEffect } from './logicEditorModel'
import { ActionEditor, RequestEditor } from './LogicActions'
import { MachineEditor, VariableEditor, type MachineCursor } from './LogicDefinitions'
import { EditorContext, type EditorTab } from './LogicInputs'
import { kinds, type Connector, type Design, type Layer, type Motion, type Page } from './protoData'
import { Modal } from './ui'
import './logic-editor.css'

export type PreviewProps = { preview: StatePreview; previewChange: (choices: StatePreview) => void }

export function PreviewControl({ design, preview, previewChange }: PreviewProps & { design: Design }) {
  const machines = design.machines ?? []
  const [open, show] = useState(preview.size > 0)
  const current =
    machines.length === 1
      ? (preview.get(machines[0].id) ?? machines[0].initial)
      : preview.size
        ? '已切换 ' + preview.size + ' 项'
        : '初始'
  return (
    <section className="fx-preview" aria-label="预览状态">
      <div>
        <button aria-expanded={open} onClick={() => show(!open)}>
          <ChevronRight size={14} />
          <b>预览状态</b>
          <small title={current}>{current}</small>
        </button>
        <button title="还原全部预览状态" disabled={!preview.size} onClick={() => previewChange(new Map())}>
          <RotateCcw size={13} />
          还原
        </button>
      </div>
      {open && (
        <div className="fx-scenarios">
          {machines.map((m) => (
            <label key={m.id}>
              <span title={m.id}>
                {m.name}
                {machines.some((other) => other.id !== m.id && other.name === m.name) && ' · ' + m.id}
              </span>
              <select
                value={preview.get(m.id) ?? m.initial}
                onChange={(e) => previewChange(new Map(preview).set(m.id, e.target.value))}
              >
                {m.states.map((s) => (
                  <option key={s} value={s}>
                    {s}
                    {m.initial === s && '（初始）'}
                  </option>
                ))}
              </select>
            </label>
          ))}
          <small>仅预览画板，不触发事件或请求。</small>
        </div>
      )}
    </section>
  )
}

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
  changeLayer,
}: {
  model: Layer
  changeLayer: (layer: Layer, key?: string) => void
}) {
  const motion = model.effect?.transition
  return (
    <div className={motion ? 'fp-pair' : ''}>
      <label>
        转场动效
        <select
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
          时长（毫秒）
          <input
            type="number"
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
        </label>
      )}
    </div>
  )
}

type Props = {
  design: Design
  page: Page
  selected?: Layer
  connectors: Connector[]
  save: (design: Design) => void
}
const tabs: Record<EditorTab, string> = {
  layer: '图层动作',
  variables: '变量',
  machines: '状态机',
  request: '接口请求',
}

export function LogicEditor(props: Props) {
  const [opened, setOpened] = useState(false)
  const { variables, machines } = props.design
  const fx = props.selected?.effect
  const summary = [
    fx?.bind && '输入绑定',
    fx?.machine && '触发事件',
    fx?.request && '接口请求',
    fx?.set && '变量赋值',
    (fx?.enable || fx?.show) && '条件',
    fx?.text && '动态文字',
  ]
    .filter(Boolean)
    .join(' · ')
  return (
    <>
      <button className="fx-launch" onClick={() => setOpened(true)}>
        <SlidersHorizontal size={17} />
        <span>
          <b>交互逻辑</b>
          <small>
            {summary ||
              (variables?.length || machines?.length
                ? (variables?.length ?? 0) + ' 个变量 · ' + (machines?.length ?? 0) + ' 个状态机'
                : '变量、状态机和接口请求')}
          </small>
        </span>
        <ChevronRight size={14} />
      </button>
      {opened && <LogicDialog {...props} close={() => setOpened(false)} />}
    </>
  )
}

function LogicDialog({ design, page, selected, connectors, save, close }: Props & { close: () => void }) {
  const [base] = useState(design)
  const [draft, update] = useState(design)
  const [tab, setTab] = useState<EditorTab>(
    selected ? 'layer' : design.machines?.length ? 'machines' : 'variables',
  )
  const [pageId, setPage] = useState(page.id)
  const [id, select] = useState(selected?.id ?? '')
  const [cursor, setCursor] = useState<MachineCursor>()
  const current = draft.pages.find((p) => p.id === pageId)!
  const layer = current.elements.find((l) => l.id === id)
  const dirty = !equalDesign(base, draft)
  const values = useMemo(
    () => new Map([...(draft.variables ?? []), ...(draft.machines ?? [])].map((v) => [v.id, v.initial])),
    [draft.variables, draft.machines],
  )
  const checked = useMemo(() => {
    const error = connectorIssue(draft, connectors, base) ?? validateLogic(draft)
    if (error || base === design) return { error, design: draft }
    const merged = mergeCanvas(base, draft, design)
    return {
      design: merged.design,
      error: merged.conflicts.length
        ? '团队刚修改了相同的交互，请重新打开后核对'
        : (connectorIssue(merged.design, connectors, design) ?? validateLogic(merged.design)),
    }
  }, [base, draft, design, connectors])
  function cancel() {
    if (!dirty || confirm('放弃尚未应用的交互设置？')) close()
  }
  function apply() {
    if (!dirty || checked.error) return
    if (canvasBytes(checked.design, design) > 6 * 1024 * 1024)
      return alert('原型已超过 6 MiB，请精简后重试。')
    save(checked.design)
    close()
  }
  return (
    <Modal title="交互逻辑" close={cancel} wide>
      <EditorContext.Provider
        value={{
          design: draft,
          update,
          values,
          pageId,
          tab: setTab,
          layer,
          patch: (fields) => layer && update(patchLayer(draft, pageId, layer.id, fields)),
        }}
      >
        <div className="fx-editor">
          <div className="fx-tabs">
            {Object.entries(tabs).map(([key, name]) => (
              <button key={key} aria-pressed={tab === key} onClick={() => setTab(key as EditorTab)}>
                {name}
              </button>
            ))}
          </div>
          <div className="fx-scroll" key={tab}>
            {(tab === 'layer' || tab === 'request') && (
              <>
                <div className="fx-grid">
                  <label>
                    画板
                    <select
                      value={pageId}
                      onChange={(e) => {
                        setPage(e.target.value)
                        select('')
                      }}
                    >
                      {draft.pages.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    目标图层
                    <select value={id} onChange={(e) => select(e.target.value)}>
                      <option value="">选择图层</option>
                      {current.elements.map((l) => (
                        <option key={l.id} value={l.id}>
                          {(l.text || l.icon || kinds[l.type]).slice(0, 48)} · {kinds[l.type]} ({l.x}, {l.y})
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                {!layer ? (
                  <small>选择图层后，可为它设置交互。切换图层会保留这里的修改。</small>
                ) : tab === 'layer' ? (
                  <ActionEditor key={pageId + id} layer={layer} />
                ) : (
                  <RequestEditor key={pageId + id} layer={layer} connectors={connectors} />
                )}
              </>
            )}
            {tab === 'variables' && <VariableEditor />}
            {tab === 'machines' && <MachineEditor cursor={cursor} setCursor={setCursor} />}
          </div>
          <div className="fx-footer">
            {checked.error ? (
              <small role="alert">{checked.error}</small>
            ) : (
              <small>应用后可一次撤销。演示时各页面共享状态。</small>
            )}
            <button onClick={cancel}>取消</button>
            <button className="fp-primary" disabled={!dirty || !!checked.error} onClick={apply}>
              应用修改
            </button>
          </div>
        </div>
      </EditorContext.Provider>
    </Modal>
  )
}
