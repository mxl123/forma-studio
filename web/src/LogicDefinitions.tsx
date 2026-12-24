import { useState } from 'react'
import { ArrowDown, ArrowUp, Plus, Trash2, X } from 'lucide-react'
import { references } from './expressions'
import { Assignments, Expr, kindOf, types, useEditor } from './LogicInputs'
import { adjustRule, newMachine, newVariable, renameState, usedBy } from './logicEditorModel'
import type { Machine, Rule, Scalar, Variable } from './protoData'

function Identity({
  item,
  set,
  remove,
}: {
  item: Variable | Machine
  set: (fields: Partial<Pick<Variable, 'name' | 'id'>>) => void
  remove: () => void
}) {
  const { design } = useEditor()
  const source = usedBy(design, item, references)
  return (
    <>
      <div className="fx-grid">
        <label>
          名称
          <input value={item.name} maxLength={60} onChange={(e) => set({ name: e.target.value })} />
        </label>
        <label>
          标识
          <input
            value={item.id}
            maxLength={40}
            disabled={!!source}
            spellCheck={false}
            onChange={(e) => set({ id: e.target.value })}
          />
        </label>
      </div>
      <div className="fx-line">
        <small>
          {source
            ? '「' + source + '」正在引用。解除引用后可修改标识或删除。'
            : '表达式通过标识读取值。名称可用中文。'}
        </small>
        <button
          className="fx-danger"
          disabled={!!source}
          onClick={() => {
            if (confirm('删除「' + item.name + '」？应用后可撤销。')) remove()
          }}
        >
          <Trash2 size={14} />
          删除
        </button>
      </div>
    </>
  )
}

function Picker({
  items,
  active,
  set,
  name,
}: {
  items: (Variable | Machine)[]
  active: number
  set: (i: number) => void
  name: string
}) {
  return (
    <select aria-label={name} value={active} onChange={(e) => set(Number(e.target.value))}>
      {items.map((item, i) => (
        <option key={i} value={i}>
          {item.name} · {item.id}
        </option>
      ))}
    </select>
  )
}

export function VariableEditor() {
  const { design, update } = useEditor()
  const variables = design.variables ?? []
  const [active, select] = useState(Math.max(0, variables.length - 1))
  const v = variables[active]
  function add(initial: Scalar) {
    select(variables.length)
    update({ ...design, variables: [...variables, newVariable(design, initial)] })
  }
  function set(fields: Partial<Variable>) {
    update({
      ...design,
      variables: variables.map((item, i) => (i === active ? { ...item, ...fields } : item)),
    })
  }
  function remove() {
    update({ ...design, variables: variables.filter((_, i) => i !== active) })
    select(Math.max(0, active - 1))
  }
  return (
    <>
      <div className="fx-presets">
        <b>新建变量</b>
        {(['', 0, false] as Scalar[]).map((initial) => (
          <button disabled={variables.length >= 128} key={typeof initial} onClick={() => add(initial)}>
            <Plus size={14} />
            {types[kindOf(initial)]}
          </button>
        ))}
      </div>
      {v ? (
        <section>
          <Picker items={variables} active={active} set={select} name="选择变量" />
          <Identity item={v} set={set} remove={remove} />
          <div className="fx-grid">
            <label>
              类型
              <select
                value={typeof v.initial}
                onChange={(e) => {
                  if (confirm('切换变量类型会重置初始值。请同时核对引用它的图层与规则。'))
                    set({
                      initial: e.target.value === 'boolean' ? false : e.target.value === 'number' ? 0 : '',
                    })
                }}
              >
                {Object.entries(types).map(([id, name]) => (
                  <option key={id} value={id}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              初始值
              {typeof v.initial === 'boolean' ? (
                <select
                  value={String(v.initial)}
                  onChange={(e) => set({ initial: e.target.value === 'true' })}
                >
                  <option value="false">关</option>
                  <option value="true">开</option>
                </select>
              ) : typeof v.initial === 'number' ? (
                <input
                  type="number"
                  step="any"
                  value={Number.isNaN(v.initial) ? '' : v.initial}
                  onChange={(e) => set({ initial: e.target.valueAsNumber })}
                />
              ) : (
                <textarea
                  maxLength={5000}
                  rows={2}
                  value={v.initial}
                  onChange={(e) => set({ initial: e.target.value })}
                />
              )}
            </label>
          </div>
        </section>
      ) : (
        <small>
          用文字记录昵称，用数值计算金额，用开关控制按钮。先创建变量，再到「图层动作」选择输入绑定或赋值。
        </small>
      )}
    </>
  )
}

function States({ machine: m, update }: { machine: Machine; update: (m: Machine) => void }) {
  const [warning, warn] = useState('')
  function add() {
    let n = m.states.length + 1
    while (m.states.includes('状态' + n)) n++
    update({ ...m, states: [...m.states, '状态' + n] })
  }
  return (
    <>
      <div className="fx-line">
        <b>状态</b>
        <button className="fx-soft" disabled={m.states.length >= 64} onClick={add}>
          <Plus size={14} />
          新增状态
        </button>
      </div>
      <div className="fx-states">
        {m.states.map((s, i) => {
          const used = m.initial === s || m.rules.some((rule) => rule.from === s || rule.to === s)
          return (
            <div className="fx-line" key={i}>
              <input
                aria-label={'状态 ' + (i + 1)}
                maxLength={40}
                value={s}
                onChange={(e) => {
                  const value = e.target.value
                  if (m.states.some((other, j) => i !== j && value === other)) return warn('状态名称不能重复')
                  warn('')
                  update(renameState(m, i, value))
                }}
              />
              <button
                disabled={used}
                title={used ? '请先更换初始状态或调整规则' : '移除状态' + s}
                onClick={() => update({ ...m, states: m.states.filter((_, j) => j !== i) })}
              >
                <X size={15} />
              </button>
            </div>
          )
        })}
      </div>
      {warning && <small role="alert">{warning}</small>}
      <label>
        初始状态
        <select value={m.initial} onChange={(e) => update({ ...m, initial: e.target.value })}>
          {m.states.map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
      </label>
      <small>重命名状态会同步更新转换规则。请另行核对条件中的状态文字。</small>
    </>
  )
}

function Rules({
  machine: m,
  update,
  active,
  select,
}: {
  machine: Machine
  update: (m: Machine) => void
  active: number
  select: (index: number) => void
}) {
  const rule = m.rules[active]
  const states = m.states.map((s) => <option key={s}>{s}</option>)
  function add() {
    select(m.rules.length)
    update({
      ...m,
      rules: [
        ...m.rules,
        { from: m.initial, event: '点击', to: m.states.find((s) => s !== m.initial) ?? m.initial },
      ],
    })
  }
  function patch(fields: Partial<Rule>) {
    // Pin this row before an event rename makes it stop matching the selected layer.
    select(active)
    const next = { ...rule, ...fields }
    if (!next.guard) delete next.guard
    if (!next.set) delete next.set
    update({ ...m, rules: m.rules.map((r, i) => (i === active ? next : r)) })
  }
  function change(action: 'up' | 'down' | 'remove') {
    if (action === 'remove' && !confirm('删除这条转换规则？')) return
    update(adjustRule(m, active, action))
    select(action === 'down' ? active + 1 : Math.max(0, active - 1))
  }
  const shadowed =
    rule && m.rules.slice(0, active).some((r) => r.from === rule.from && r.event === rule.event && !r.guard)
  return (
    <section>
      <div className="fx-line">
        <b>转换规则 · {m.rules.length}</b>
        <button className="fx-soft" disabled={m.rules.length >= 256} onClick={add}>
          <Plus size={14} />
          新增规则
        </button>
      </div>
      <small>按顺序执行第一条匹配的规则。可在「图层动作」中选择事件。</small>
      {rule && (
        <>
          <div className="fx-line">
            <select aria-label="选择规则" value={active} onChange={(e) => select(Number(e.target.value))}>
              {m.rules.map((r, i) => (
                <option key={i} value={i}>
                  {i + 1}　{r.from}　→　{r.to}　·　{r.event}
                  {r.guard ? '（有条件）' : ''}
                </option>
              ))}
            </select>
            <button title="规则上移" disabled={!active} onClick={() => change('up')}>
              <ArrowUp size={15} />
            </button>
            <button title="规则下移" disabled={active === m.rules.length - 1} onClick={() => change('down')}>
              <ArrowDown size={15} />
            </button>
            <button title="删除规则" className="fx-danger" onClick={() => change('remove')}>
              <Trash2 size={15} />
            </button>
          </div>
          <div className="fx-rule">
            <label>
              当前状态
              <select value={rule.from} onChange={(e) => patch({ from: e.target.value })}>
                {states}
              </select>
            </label>
            <label>
              收到事件
              <input
                value={rule.event ?? ''}
                maxLength={40}
                onChange={(e) => patch({ event: e.target.value })}
              />
            </label>
            <label>
              切换到
              <select value={rule.to} onChange={(e) => patch({ to: e.target.value })}>
                {states}
              </select>
            </label>
          </div>
          {shadowed && (
            <small role="alert">前面已有相同起点与事件的无条件规则。请将本条上移或调整条件。</small>
          )}
          <Expr
            name="执行条件"
            value={rule.guard}
            placeholder="留空表示总是执行"
            expected="boolean"
            set={(guard) => patch({ guard })}
          />
          <Assignments pairs={rule.set} set={(set) => patch({ set })} />
        </>
      )}
    </section>
  )
}

export type MachineCursor = { target: string; machine: number; rule: number }

export function MachineEditor({
  cursor,
  setCursor,
}: {
  cursor?: MachineCursor
  setCursor: (value: MachineCursor) => void
}) {
  const { design, update, pageId, layer } = useEditor()
  const machines = design.machines ?? []
  // Keep the author's place across tabs. For a new target, start at its own event.
  const target = [pageId, layer?.id, layer?.effect?.machine, layer?.effect?.event].join(':')
  const saved = cursor?.target === target ? cursor : undefined
  const linked = machines.findIndex((m) => m.id === layer?.effect?.machine)
  const active = saved?.machine ?? (linked < 0 ? Math.max(0, machines.length - 1) : linked)
  const machine = machines[active]
  const rule =
    saved?.rule ?? Math.max(0, machine?.rules.findIndex((r) => r.event === layer?.effect?.event) ?? 0)
  function select(index: number) {
    setCursor({ target, machine: index, rule: 0 })
  }
  function add(kind: 'blank' | 'toggle' | 'request') {
    select(machines.length)
    update({ ...design, machines: [...machines, newMachine(design, kind)] })
  }
  function set(fields: Partial<Machine>) {
    update({ ...design, machines: machines.map((m, i) => (i === active ? { ...m, ...fields } : m)) })
  }
  function remove() {
    update({ ...design, machines: machines.filter((_, i) => i !== active) })
    select(Math.max(0, active - 1))
  }
  return (
    <>
      <div className="fx-presets">
        <b>新建状态机</b>
        <button disabled={machines.length >= 32} onClick={() => add('blank')}>
          空白流程
        </button>
        <button disabled={machines.length >= 32} onClick={() => add('toggle')}>
          开关切换
        </button>
        <button disabled={machines.length >= 32} onClick={() => add('request')}>
          请求与重试
        </button>
      </div>
      {machine ? (
        <div className="fx-columns" key={active}>
          <section>
            <Picker items={machines} active={active} set={select} name="选择状态机" />
            <Identity item={machine} set={set} remove={remove} />
            <States machine={machine} update={set} />
          </section>
          <Rules
            machine={machine}
            update={set}
            active={rule}
            select={(index) => setCursor({ target, machine: active, rule: index })}
          />
        </div>
      ) : (
        <small>
          状态机描述一个流程怎样变化。例如从待提交进入提交中，再根据结果进入成功或失败。选择上方模板即可开始。
        </small>
      )}
    </>
  )
}
