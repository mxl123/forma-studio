import { useMemo, useRef, useState } from 'react'
import { ArrowUpRight, Check, ChevronRight, Link, ListChecks, Plus, Trash2 } from 'lucide-react'
import { createPlayback, type Playback } from './behavior'
import { equalDesign } from './canvasMerge'
import {
  bind,
  editGroup,
  missingCondition,
  needsOption,
  referencesGroup,
  removeGroup,
  setVisibility,
  staleBindings,
  validateRule,
  type Bindings,
} from './behaviorInspectorModel'
import {
  kinds,
  uid,
  type Behavior,
  type ChoiceGroup,
  type Connector,
  type Design,
  type Layer,
  type Page,
  type Visibility,
} from './protoData'
import { Modal } from './ui'
import { LogicEditor } from './LogicEditor'
import { MotionControl } from './MotionControl'
import { LayerAnimationControl } from './LayerAnimationControl'
import './behavior-inspector.css'

type Props = {
  design: Design
  connectors: Connector[]
  page: Page
  selected?: Layer
  changeLayer: (l: Layer, key?: string) => void
  save: (d: Design) => void
}

type LayerProps = Pick<Props, 'design' | 'page' | 'changeLayer'> & { model: Layer }

const actions = {
  option: ['切换选项', '点击选中，再次点击取消。单选时会自动替换原选项。'],
  submit: ['提交选择', '满足选择条件后才能提交和跳转。提交结果只在本次演示中生效。'],
  discard: ['放弃修改', '撤销本次修改，恢复到上次提交的选项。'],
  clear: ['清空选择', '清空当前选择，保留上次提交的结果。'],
  reset: ['重置选择', '将当前选择和已提交的结果都恢复为默认选项。'],
}
const displays = {
  count: ['显示数量', '自动显示已选数量与上限。'],
  hint: ['显示提示', '自动提示还差几项、已达上限或能否提交。'],
  values: ['显示当前选择', '实时列出所选项目。没有选择时显示原文字。'],
  saved: ['显示提交结果', '列出上次提交的项目。没有记录时显示原文字。'],
}
const roles = { ...actions, ...displays }
const canShowText = (l: Layer) => ['text', 'button', 'input'].includes(l.type)
const title = (l: Layer) => l.text?.trim().slice(0, 80) || l.icon || kinds[l.type]
const defaultKind = (l: Layer) => (l.type === 'text' ? 'count' : 'option')
const activeBg = '#194b40'
const activeColor = '#ffffff'

function newRule(groups: ChoiceGroup[] = []): ChoiceGroup {
  let n = groups.length + 1
  while (groups.some((g) => g.name === '选择组 ' + n)) n++
  return { id: uid(), name: '选择组 ' + n, min: 1, max: 3 }
}

function RolePicker({
  layer,
  behavior,
  update,
}: {
  layer: Layer
  behavior: Behavior
  update: (behavior: Behavior) => void
}) {
  return (
    <select
      aria-label={title(layer) + '的交互行为'}
      value={behavior.kind}
      onChange={(e) => update({ group: behavior.group, kind: e.target.value as Behavior['kind'] })}
    >
      <optgroup label="点击动作">
        {Object.entries(actions).map(([key, [label]]) => (
          <option key={key} value={key}>
            {label}
          </option>
        ))}
      </optgroup>
      {(canShowText(layer) || behavior.kind in displays) && (
        <optgroup label="动态文案">
          {Object.entries(displays).map(([key, [label]]) => (
            <option key={key} value={key}>
              {label}
            </option>
          ))}
        </optgroup>
      )}
    </select>
  )
}

export function JumpControl({ page, model, design, changeLayer }: LayerProps) {
  return (
    <>
      <label>
        <span>
          <Link size={13} /> 点击跳转
        </span>
        <select
          value={model.link ?? ''}
          disabled={!!model.effect?.bind}
          title={model.effect?.bind ? '请先解除输入绑定' : undefined}
          onChange={(e) => {
            const { link: _, ...layer } = model
            changeLayer(e.target.value ? { ...layer, link: e.target.value } : layer)
          }}
        >
          <option value="">无跳转</option>
          {design.pages.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
              {p === page ? '（本页）' : ''}
            </option>
          ))}
        </select>
      </label>
      {model.link && <MotionControl model={model} changeLayer={changeLayer} />}
    </>
  )
}

function DynamicText({ model, changeLayer }: Pick<LayerProps, 'model' | 'changeLayer'>) {
  const field = useRef<HTMLTextAreaElement>(null)
  function insert(token: string) {
    const el = field.current!
    if (el.textLength - (el.selectionEnd - el.selectionStart) + token.length > el.maxLength) return
    el.setRangeText(token, el.selectionStart, el.selectionEnd, 'end')
    changeLayer({ ...model, text: el.value }, 'text')
    el.focus()
  }
  return (
    <details className="bi-template">
      <summary>自定义动态文案</summary>
      <textarea
        ref={field}
        aria-label="动态文案"
        placeholder="点击下方变量插入到文字中"
        rows={3}
        maxLength={5000}
        value={model.text ?? ''}
        onChange={(e) => changeLayer({ ...model, text: e.target.value }, 'text')}
      />
      <div>
        {Object.entries({
          count: '已选数',
          min: '下限',
          max: '上限',
          values: '当前选择',
          saved: '提交结果',
        }).map(([key, label]) => (
          <button key={key} onClick={() => insert('{{' + key + '}}')}>
            {label}
          </button>
        ))}
      </div>
      <small>插入变量后，演示会优先显示这段文案。</small>
    </details>
  )
}

const conditions: Record<Visibility['condition'], string> = {
  selected: '选中了指定选项',
  unselected: '未选中指定选项',
  empty: '尚未选择',
  filled: '已选择至少一项',
  valid: '可以提交',
  invalid: '暂时不能提交',
  changed: '与上次提交不同',
  unchanged: '与上次提交相同',
}

function VisibilityControl({
  model,
  changeLayer,
  states,
}: Pick<LayerProps, 'model' | 'changeLayer'> & { states: Playback }) {
  const rule = model.visibleWhen
  const options = rule && states.get(rule.group)?.labels
  const all = [...states.values()]
  const firstOption = all.find((s) => s.labels.size)
  const missing = rule?.value && !options?.has(rule.value)
  function choose(condition?: Visibility['condition'], group = rule?.group ?? model.behavior?.group) {
    if (!condition) return changeLayer(setVisibility(model))
    const current = group && states.get(group)
    const source =
      current && (!needsOption(condition) || current.labels.size)
        ? current
        : needsOption(condition)
          ? firstOption
          : all[0]
    if (!source) return
    const value =
      rule?.value && source.labels.has(rule.value) ? rule.value : source.labels.keys().next().value
    changeLayer(setVisibility(model, source.group.id, condition, value))
  }
  return (
    <>
      <label>
        显示条件
        <select
          value={rule?.condition ?? ''}
          disabled={!states.size && !rule}
          onChange={(e) => choose((e.target.value as Visibility['condition']) || undefined)}
        >
          <option value="">始终显示</option>
          {Object.entries(conditions).map(([id, name]) => (
            <option key={id} value={id} disabled={needsOption(id as Visibility['condition']) && !firstOption}>
              {name}
            </option>
          ))}
        </select>
      </label>
      {rule && (
        <>
          <label>
            依据选择组
            <select value={rule.group} onChange={(e) => choose(rule.condition, e.target.value)}>
              {all.map(({ group, labels }) => (
                <option
                  key={group.id}
                  value={group.id}
                  disabled={needsOption(rule.condition) && !labels.size}
                >
                  {group.name}
                </option>
              ))}
            </select>
          </label>
          {needsOption(rule.condition) && (
            <label>
              指定选项
              <select
                value={rule.value}
                onChange={(e) =>
                  changeLayer(setVisibility(model, rule.group, rule.condition, e.target.value))
                }
              >
                {missing && (
                  <option disabled value={rule.value}>
                    选项已移除
                  </option>
                )}
                {options &&
                  [...options].map(([id, label]) => (
                    <option key={id} value={id}>
                      {label.text || id}
                    </option>
                  ))}
              </select>
            </label>
          )}
          {missing ? (
            <small role="alert">指定选项已不存在，请重新选择或改为始终显示。</small>
          ) : (
            <small>演示时仅在满足条件后显示此图层。</small>
          )}
        </>
      )}
    </>
  )
}

function LayerBehavior({ design, page, model, changeLayer, states }: LayerProps & { states: Playback }) {
  const [error, warn] = useState<{ design: Design; text: string }>()
  const behavior = model.behavior
  const groups = design.groups ?? []
  const state = behavior && states.get(behavior.group)
  function update(b?: Behavior) {
    if (b?.kind === 'option' && b.initial) {
      const group = groups.find((g) => g.id === b.group)!
      const draft = editGroup(design, page.id, group, new Map([[model.id, b]]))
      const initial = createPlayback(draft).get(group.id)!.initial.values.size
      const problem = validateRule(group, initial)
      if (problem) return warn({ design, text: problem })
    }
    warn(undefined)
    changeLayer(bind(model, b))
  }
  return (
    <div className="fp-block">
      <div className="bi-name">
        <b title={title(model)}>{title(model)}</b>
        <small>{kinds[model.type]}</small>
      </div>
      <JumpControl {...{ model, page, design, changeLayer }} />
      {!model.link && <MotionControl model={model} changeLayer={changeLayer} />}
      {model.type !== 'hotspot' && <LayerAnimationControl {...{ design, page, model, changeLayer }} />}
      {model.effect?.bind && <small>已绑定输入。解除后才能设置跳转和选择组行为。</small>}
      {!model.link && !model.effect?.bind && design.pages.length > 1 && (
        <small>也可以点击「连线」，将图层边缘的闪电拖到目标画板。</small>
      )}
      {groups.length > 0 && !model.effect?.bind && (
        <label>
          关联选择组
          <select
            value={behavior?.group ?? ''}
            onChange={(e) => {
              const group = e.target.value
              update(group ? { group, kind: behavior?.kind ?? defaultKind(model) } : undefined)
            }}
          >
            <option value="">{behavior ? '解除关联' : '未关联'}</option>
            {groups.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
          </select>
        </label>
      )}
      {behavior && state && (
        <>
          <label>
            交互行为
            <RolePicker layer={model} behavior={behavior} update={update} />
          </label>
          {behavior.kind === 'option' && (
            <>
              <label className="fp-check">
                <input
                  type="checkbox"
                  checked={!!behavior.initial}
                  onChange={(e) => update({ ...behavior, initial: e.target.checked })}
                />
                默认选中
              </label>
              {!behavior.initial && state.initial.values.has(behavior.value ?? model.id) && (
                <small>同一选项已在其他图层设为默认选中。</small>
              )}
              {(state.labels.size > 1 || behavior.value) && (
                <label>
                  跨图层同步
                  <select
                    value={behavior.value ?? ''}
                    onChange={(e) => {
                      const { value: _, ...b } = behavior
                      update(e.target.value ? { ...b, value: e.target.value } : b)
                    }}
                  >
                    <option value="">使用本图层 ID</option>
                    {[...state.labels]
                      .filter(([id]) => id !== model.id || behavior.value === id)
                      .map(([id, label]) => (
                        <option value={id} key={id}>
                          {label.text || id} · {id}
                        </option>
                      ))}
                  </select>
                </label>
              )}
            </>
          )}
          {error?.design === design && <small role="alert">{error.text}</small>}
          <small>
            {roles[behavior.kind][1]}
            {model.link && behavior.kind in actions && behavior.kind !== 'submit' && '执行成功后跳转。'}
          </small>
          {canShowText(model) && <DynamicText model={model} changeLayer={changeLayer} />}
        </>
      )}
      {states.size > 0 && <VisibilityControl model={model} changeLayer={changeLayer} states={states} />}
    </div>
  )
}

export function BehaviorInspector(props: Props) {
  const { design, selected } = props
  const [editing, edit] = useState<ChoiceGroup | 'new'>()
  const states = useMemo(() => createPlayback(design), [design])
  return (
    <>
      {selected && <LayerBehavior {...props} model={selected} states={states} />}
      <LogicEditor {...props} />
      <div className="fp-block">
        <div className="bi-heading">
          <ListChecks size={16} />
          <b>选择组</b>
        </div>
        {!states.size && (
          <small>勾选同一页的兴趣标签，设置单选或多选。再关联计数、提示和提交按钮，在演示中试用。</small>
        )}
        {states.size > 0 && (
          <div className="bi-groups">
            {[...states.values()].map(({ group, labels, initial }) => (
              <button
                key={group.id}
                className={selected?.behavior?.group === group.id ? 'is-current' : ''}
                onClick={() => edit(group)}
              >
                <i
                  style={{ background: group.activeBg ?? activeBg, color: group.activeColor ?? activeColor }}
                >
                  <Check size={13} />
                </i>
                <span>
                  <b>{group.name}</b>
                  <small>
                    {group.max === 1 ? '单选' : group.min + '–' + group.max + ' 项'} · {labels.size} 个选项 ·
                    默认 {initial.values.size}
                  </small>
                </span>
                <ChevronRight size={14} />
              </button>
            ))}
          </div>
        )}
        <button className="fp-add" disabled={states.size >= 64} onClick={() => edit('new')}>
          <Plus size={15} />
          新建选择组
        </button>
        {states.size >= 64 && <small>已达到 64 个选择组上限。</small>}
        {!!states.size && <small>点击组名可批量关联本页图层。选择状态会在本次演示的各页面间同步。</small>}
      </div>
      {editing && (
        <GroupEditor
          {...props}
          original={editing === 'new' ? undefined : editing}
          close={() => edit(undefined)}
        />
      )}
    </>
  )
}

function GroupEditor({
  design,
  page,
  selected,
  save,
  original,
  close,
}: Props & { original?: ChoiceGroup; close: () => void }) {
  const [before] = useState(page)
  const [rule, setRule] = useState<ChoiceGroup>(() => original ?? newRule(design.groups))
  const [multiple, setMultiple] = useState(rule.max > 1)
  const [changes, setChanges] = useState<Bindings>(new Map())
  const [query, search] = useState('')
  const draft = useMemo(
    () => editGroup(design, page.id, { ...rule, name: rule.name.trim() }, changes),
    [design, page.id, rule, changes],
  )
  const state = useMemo(() => createPlayback(draft).get(rule.id)!, [draft, rule.id])
  const missing = useMemo(() => missingCondition(draft, rule.id, state.labels), [draft, rule.id, state])
  const current = design.groups?.find((g) => g.id === rule.id)
  const stale =
    !equalDesign(original, current) ||
    staleBindings(before.elements, page.elements, changes) ||
    page.elements.some((l) => l.effect?.bind && changes.get(l.id))
  const issue =
    (stale ? '该组或关联图层已更新，请关闭后重新打开' : undefined) ??
    (draft.groups!.length > 64 ? '最多可创建 64 个选择组' : undefined) ??
    validateRule(rule, state.initial.values.size) ??
    (multiple && rule.max < 2 ? '多选上限至少为 2，也可以改为单选' : undefined)
  const available = page.elements.filter(
    (l) => !l.effect?.bind && (!l.behavior || l.behavior.group === rule.id),
  )
  const binding = (l: Layer) => (changes.has(l.id) ? changes.get(l.id) : l.behavior)
  const bound = available.filter(binding).length
  const rank = (l: Layer) => (l.id === selected?.id ? 0 : l.behavior ? 1 : l.type === 'button' ? 2 : 3)
  const rows = available
    .filter((l) =>
      (title(l) + ' ' + kinds[l.type] + ' ' + l.id).toLowerCase().includes(query.trim().toLowerCase()),
    )
    .sort((a, b) => rank(a) - rank(b) || a.y - b.y || a.x - b.x)
  function patch(fields: Partial<ChoiceGroup>) {
    setRule({ ...rule, ...fields })
  }
  function remove() {
    const count = design.pages.reduce(
      (n, p) => n + p.elements.filter((l) => referencesGroup(l, rule.id)).length,
      0,
    )
    if (
      confirm(
        '删除「' +
          original!.name +
          '」并解除所有页面中 ' +
          count +
          ' 个图层与该组相关的行为和显示条件？图层和跳转将保留。',
      )
    ) {
      save(removeGroup(design, rule.id))
      close()
    }
  }
  return (
    <Modal title={original ? '编辑选择组' : '新建选择组'} close={close} wide>
      <div className="bi-editor">
        <section>
          <label>
            组名
            <input
              value={rule.name}
              placeholder="例如，兴趣偏好"
              maxLength={60}
              onFocus={(e) => e.target.select()}
              onChange={(e) => patch({ name: e.target.value })}
            />
          </label>
          <div className="bi-modes">
            <button
              aria-pressed={!multiple}
              onClick={() => {
                setMultiple(false)
                patch({ min: rule.min === 0 ? 0 : 1, max: 1 })
              }}
            >
              单选
            </button>
            <button
              aria-pressed={multiple}
              onClick={() => {
                setMultiple(true)
                if (!multiple) patch({ max: 3 })
              }}
            >
              多选
            </button>
          </div>
          <div className="fp-pair">
            <label>
              最少选择
              <input
                type="number"
                min={0}
                max={multiple ? 100 : 1}
                value={Number.isNaN(rule.min) ? '' : rule.min}
                onChange={(e) => patch({ min: e.target.valueAsNumber })}
              />
            </label>
            <label>
              最多选择
              <input
                type="number"
                min={multiple ? 2 : 1}
                max={100}
                disabled={!multiple}
                value={Number.isNaN(rule.max) ? '' : rule.max}
                onChange={(e) => patch({ max: e.target.valueAsNumber })}
              />
            </label>
          </div>
          <label className="fp-check">
            <input
              type="checkbox"
              checked={!!rule.requireChange}
              onChange={(e) => patch({ requireChange: e.target.checked })}
            />
            选择有变化时才能提交
          </label>
          <div className="bi-colors">
            <span style={{ background: rule.activeBg ?? activeBg, color: rule.activeColor ?? activeColor }}>
              <Check size={14} />
              已选中
            </span>
            <label>
              背景
              <input
                type="color"
                value={(rule.activeBg ?? activeBg).slice(0, 7)}
                onChange={(e) => patch({ activeBg: e.target.value })}
              />
            </label>
            <label>
              文字
              <input
                type="color"
                value={(rule.activeColor ?? activeColor).slice(0, 7)}
                onChange={(e) => patch({ activeColor: e.target.value })}
              />
            </label>
          </div>
          <small>规则适用于所有页面。提交只更新本次演示的结果。</small>
        </section>
        <section>
          <div className="bi-name">
            <b>关联本页图层</b>
            <small>已关联 {bound} 个</small>
          </div>
          <input
            type="search"
            aria-label="搜索本页图层"
            placeholder="搜索图层名称、类型或 ID"
            value={query}
            onChange={(e) => search(e.target.value)}
          />
          <div className="bi-rows">
            {rows.map((l) => {
              const b = binding(l)
              const set = (value?: Behavior) => setChanges(new Map(changes).set(l.id, value))
              const name = title(l)
              const to = design.pages.find((p) => p.id === l.link)
              return (
                <div key={l.id} className={'bi-binding' + (b ? ' is-bound' : '')}>
                  <label className="fp-check" title={name + ' · ' + l.id}>
                    <input
                      type="checkbox"
                      checked={!!b}
                      aria-label={'关联' + name}
                      onChange={(e) =>
                        set(
                          e.target.checked
                            ? (l.behavior ?? { group: rule.id, kind: defaultKind(l) })
                            : undefined,
                        )
                      }
                    />
                    <span>
                      <b>{name}</b>
                      <small>
                        {l.id === selected?.id && '当前 · '}
                        {kinds[l.type]} ({l.x}, {l.y})
                      </small>
                    </span>
                  </label>
                  {to && (
                    <span className="bi-link" title={'跳转到' + to.name}>
                      <ArrowUpRight size={14} />
                    </span>
                  )}
                  {b && <RolePicker layer={l} behavior={b} update={set} />}
                  {b?.kind === 'option' && (
                    <label className="fp-check">
                      <input
                        aria-label={name + '默认选中'}
                        type="checkbox"
                        checked={!!b.initial}
                        onChange={(e) => set({ ...b, initial: e.target.checked })}
                      />
                      默认
                    </label>
                  )}
                </div>
              )
            })}
            {!rows.length && <small>{query ? '没有匹配的图层' : '本页暂无可关联的图层'}</small>}
          </div>
          <small>
            勾选后可设置行为。带 ↗ 的图层保留原跳转。
            {available.length < page.elements.length && '已隐藏其他组和已绑定输入的图层。'}
          </small>
        </section>
      </div>
      <div className="bi-summary" role={issue ? 'alert' : 'status'}>
        {issue ??
          '全组共 ' +
            state.labels.size +
            ' 个选项，默认选中 ' +
            state.initial.values.size +
            ' 个' +
            (state.labels.size < rule.min ? '。请补充选项后再演示提交。' : '')}
      </div>
      {missing && (
        <p role="alert">
          「{missing.page.name}」中的「{title(missing.layer)}」引用了已移除的选项，请重新设置显示条件。
        </p>
      )}
      <div className="bi-actions">
        {original && (
          <button disabled={stale} onClick={remove}>
            <Trash2 size={15} />
            删除组
          </button>
        )}
        <button onClick={close}>取消</button>
        <button
          className="fp-primary"
          disabled={!!issue}
          onClick={() => {
            save(draft)
            close()
          }}
        >
          {original ? '保存更改' : bound ? '创建选择组' : '创建空组'}
        </button>
      </div>
    </Modal>
  )
}
