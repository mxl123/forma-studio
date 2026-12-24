import { useState } from 'react'
import { Trash2, X } from 'lucide-react'
import { Assignments, Expr, useEditor } from './LogicInputs'
import { changeEventMachine, compact, preset, putPair } from './logicEditorModel'
import type { Connector, Layer, Machine, RequestAction } from './protoData'

const events = (m?: Machine) => [...new Set(m?.rules.map((r) => r.event).filter(Boolean))]

function EventPicker({
  machine,
  name,
  value,
  set,
  optional = false,
}: {
  machine: Machine
  name: string
  value?: string
  set: (v: string) => void
  optional?: boolean
}) {
  const labels = events(machine)
  return (
    <label>
      {name}
      <select value={value ?? ''} onChange={(e) => set(e.target.value)}>
        <option value="" disabled={!optional}>
          {optional ? '不触发' : '选择事件'}
        </option>
        {value && !labels.includes(value) && (
          <option disabled value={value}>
            {value}（已移除）
          </option>
        )}
        {labels.map((event) => (
          <option key={event}>{event}</option>
        ))}
      </select>
    </label>
  )
}

export function ActionEditor({ layer }: { layer: Layer }) {
  const { design, patch, tab, update, pageId } = useEditor()
  const effect = layer.effect ?? {}
  const variables = design.variables ?? []
  const machines = design.machines ?? []
  const machine = machines.find((m) => m.id === effect.machine)
  const canBind =
    layer.type === 'input' &&
    !layer.link &&
    !layer.behavior &&
    !effect.machine &&
    !effect.request &&
    !effect.set
  const text = ['button', 'text', 'input'].includes(layer.type)
  function quick(kind: 'counter' | 'toggle' | 'input' | 'number') {
    if ((kind === 'counter' || kind === 'toggle') && effect.text && !confirm('用预设替换当前动态文字？'))
      return
    update(preset(design, pageId, layer, kind))
  }
  return (
    <>
      {canBind && (
        <section>
          <label>
            输入绑定
            <select value={effect.bind ?? ''} onChange={(e) => patch({ bind: e.target.value })}>
              <option value="">不绑定</option>
              {variables
                .filter((v) => typeof v.initial !== 'boolean')
                .map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name} · {v.id}
                  </option>
                ))}
            </select>
          </label>
          {!effect.bind && (
            <div className="fx-presets">
              <button disabled={variables.length >= 128} onClick={() => quick('input')}>
                新建文字绑定
              </button>
              <button disabled={variables.length >= 128} onClick={() => quick('number')}>
                新建数值绑定
              </button>
            </div>
          )}
          <small>输入后自动更新变量。解除绑定后可设置点击动作。</small>
        </section>
      )}
      {layer.type === 'input' && !canBind && <small>要绑定输入，请先移除跳转、选择组行为和点击动作。</small>}
      {text && layer.type !== 'input' && !effect.set && (
        <div className="fx-presets">
          <button disabled={variables.length >= 128} onClick={() => quick('counter')}>
            点击计数
          </button>
          <button disabled={variables.length >= 128} onClick={() => quick('toggle')}>
            切换开关
          </button>
          <small>自动创建变量和动态文字</small>
        </div>
      )}
      {!effect.bind && (
        <section>
          <div className="fx-line">
            <b>点击时</b>
            <button className="fx-soft" onClick={() => tab('request')}>
              {effect.request ? '编辑接口请求' : '添加接口请求'}
            </button>
          </div>
          {machines.length ? (
            <div className="fx-grid">
              <label>
                状态机
                <select
                  value={effect.machine ?? ''}
                  onChange={(e) => {
                    if (
                      (effect.request?.success || effect.request?.failure) &&
                      !confirm('切换状态机会清除请求的成功和失败事件，继续吗？')
                    )
                      return
                    const id = e.target.value
                    patch(changeEventMachine(effect, id, events(machines.find((m) => m.id === id))[0]))
                  }}
                >
                  <option value="">不触发</option>
                  {machines.map((m) => (
                    <option key={m.id} value={m.id} disabled={!events(m).length}>
                      {m.name} · {m.id}
                      {!events(m).length && '（暂无规则）'}
                    </option>
                  ))}
                </select>
              </label>
              {machine && (
                <EventPicker
                  machine={machine}
                  name="触发事件"
                  value={effect.event}
                  set={(event) => patch({ event })}
                />
              )}
            </div>
          ) : (
            <button className="fx-soft" onClick={() => tab('machines')}>
              创建状态机
            </button>
          )}
          <Assignments pairs={effect.set} set={(set) => patch({ set })} />
        </section>
      )}
      <section>
        <b>显示与可用性</b>
        <div className="fx-grid">
          <Expr
            name="显示条件"
            value={effect.show}
            placeholder="留空沿用图层显示条件"
            expected="boolean"
            set={(show) => patch({ show })}
          />
          <Expr
            name="启用条件"
            value={effect.enable}
            placeholder="留空默认可用"
            expected="boolean"
            set={(enable) => patch({ enable })}
          />
        </div>
        {text && (
          <Expr
            name="动态文字"
            value={effect.text}
            placeholder="例如 '合计 ' + amount"
            set={(text) => patch({ text })}
          />
        )}
        <small>可从预设选择变量或状态。已有选择组条件时，两种条件都满足才会显示。</small>
      </section>
    </>
  )
}

function Parameters({
  request,
  connector,
  change,
}: {
  request: RequestAction
  connector?: Connector
  change: (patch: Partial<RequestAction>) => void
}) {
  const [key, input] = useState('')
  const params = request.params ?? {}
  const keys = Object.keys(params)
  const names = [...new Set([...(connector?.params ?? []), ...keys])]
  const invalid =
    key &&
    (!/^[A-Za-z_][A-Za-z0-9_-]{0,63}$/.test(key) ||
      ['__proto__', 'constructor', 'prototype'].includes(key) ||
      keys.includes(key))
  return (
    <section>
      <b>请求参数</b>
      {!connector && (
        <div className="fx-line">
          <input
            aria-label="参数名"
            maxLength={64}
            placeholder="填写参数名"
            value={key}
            onChange={(e) => input(e.target.value)}
          />
          <button
            className="fx-soft"
            disabled={!key || !!invalid || keys.length >= 32}
            onClick={() => {
              change({ params: putPair(params, key, '') })
              input('')
            }}
          >
            添加参数
          </button>
        </div>
      )}
      {invalid && <small role="alert">请用未重复的英文参数名，以字母或下划线开头。</small>}
      {connector && !names.length && <small>此接口无需参数。</small>}
      {names.map((name) => (
        <div className="fx-assignment" key={name}>
          <Expr
            name={name}
            value={Object.hasOwn(params, name) ? params[name] : ''}
            set={(value) => change({ params: putPair(params, name, value) })}
          />
          {!connector?.params.includes(name) && (
            <button title={'移除参数' + name} onClick={() => change({ params: putPair(params, name) })}>
              <X size={15} />
            </button>
          )}
        </div>
      ))}
    </section>
  )
}

export function RequestEditor({ layer, connectors }: { layer: Layer; connectors: Connector[] }) {
  const { design, patch, update, pageId, tab } = useEditor()
  const effect = layer.effect ?? {}
  const request = effect.request
  const machine = design.machines?.find((m) => m.id === effect.machine)
  const connector = connectors.find((c) => c.id === request?.api)
  const [custom, manual] = useState(!connectors.length || (!!request && !connector))
  const [api, write] = useState('')
  const invalidApi =
    api &&
    (!/^[A-Za-z_][A-Za-z0-9_-]{0,63}$/.test(api) || ['__proto__', 'constructor', 'prototype'].includes(api))
  function change(fields: Partial<RequestAction>) {
    patch({ request: compact({ ...request!, ...fields }) })
  }
  function select(id: string) {
    if (
      request &&
      !confirm(
        id
          ? '切换接口会清除原请求的参数和响应设置，继续吗？'
          : '移除请求和响应设置？已配置的点击事件会保留。',
      )
    )
      return
    const target = connectors.find((c) => c.id === id)
    patch({
      request: id
        ? {
            api: id,
            ...(target?.params.length
              ? { params: Object.fromEntries(target.params.map((k) => [k, ''])) }
              : {}),
          }
        : undefined,
    })
  }
  if (effect.bind) return <small>该图层已绑定输入，请选择按钮或其他可点击图层发起请求。</small>
  return (
    <>
      <section>
        <div className="fx-line">
          <b>点击图层时请求</b>
          {request && (
            <button className="fx-danger" onClick={() => select('')}>
              <Trash2 size={15} />
              移除请求
            </button>
          )}
        </div>
        <select
          aria-label="接口"
          value={request?.api ?? ''}
          onChange={(e) => {
            select(e.target.value)
            manual(false)
          }}
        >
          <option value="">不请求</option>
          {request && !connector && <option value={request.api}>{request.api}（尚未配置）</option>}
          {connectors.map((c) => (
            <option key={c.id} value={c.id}>
              {c.method} · {c.name} · {c.id}
            </option>
          ))}
        </select>
        {connector?.description && <small>{connector.description}</small>}
        <details open={custom} onToggle={(e) => manual(e.currentTarget.open)}>
          <summary>手动填写接口标识</summary>
          <div className="fx-line">
            <input
              aria-label="接口标识"
              placeholder="例如 room_detail"
              value={api}
              maxLength={64}
              onChange={(e) => write(e.target.value)}
            />
            <button
              className="fx-soft"
              disabled={!api || !!invalidApi || request?.api === api}
              onClick={() => {
                select(api)
                write('')
              }}
            >
              使用接口
            </button>
          </div>
          {invalidApi && (
            <small role="alert">
              请填写接口标识，不含网址或空格。可用英文、数字、下划线或短横线，以字母或下划线开头。
            </small>
          )}
        </details>
        <small>
          {request && !connector ? '此接口尚未在服务端配置，演示将走失败流程。' : '接口由服务端配置。'}
          请勿在原型填写密钥和个人敏感信息。
        </small>
      </section>
      {request && (
        <>
          <Parameters key={request.api} request={request} connector={connector} change={change} />
          <section>
            <Assignments
              response
              exclude={request.error}
              pairs={request.map}
              set={(map) => change({ map })}
            />
            <label>
              错误信息写入
              <select value={request.error ?? ''} onChange={(e) => change({ error: e.target.value })}>
                <option value="">不保存</option>
                {design.variables
                  ?.filter((v) => typeof v.initial === 'string' && !Object.hasOwn(request.map ?? {}, v.id))
                  .map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.name} · {v.id}
                    </option>
                  ))}
              </select>
            </label>
          </section>
          <section>
            <div className="fx-line">
              <b>请求结果</b>
              <button className="fx-soft" onClick={() => tab('layer')}>
                选择触发事件
              </button>
            </div>
            {machine ? (
              <div className="fx-grid">
                <EventPicker
                  machine={machine}
                  name="成功时"
                  optional
                  value={request.success}
                  set={(success) => change({ success })}
                />
                <EventPicker
                  machine={machine}
                  name="失败时"
                  optional
                  value={request.failure}
                  set={(failure) => change({ failure })}
                />
              </div>
            ) : (
              <>
                <button
                  disabled={(design.machines?.length ?? 0) >= 32}
                  className="fx-soft"
                  onClick={() => update(preset(design, pageId, layer, 'request'))}
                >
                  创建加载与重试流程
                </button>
                <small>点击后进入提交中，成功后完成，失败后可再次提交。</small>
              </>
            )}
          </section>
        </>
      )}
    </>
  )
}
