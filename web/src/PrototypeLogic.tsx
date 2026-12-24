import { useState, useEffect, useMemo, useLayoutEffect, useRef, type RefObject } from 'react'
import { LoaderCircle, ArrowUpRight, Activity, X } from 'lucide-react'
import { type Connector, type Design, type Layer, type Motion, type Scalar } from './protoData'
import { createLogic, step, input, settle, type Logic } from './logic'
import { captureMotion } from './motion'
import { api, message } from './core'
import { Modal } from './ui'
import './prototypeLogic.css'

type Pending = { layer: Layer; connector: Connector; params: Record<string, Scalar>; send: () => void }
type Args = {
  design: Design
  projectId?: string
  stage: RefObject<HTMLDivElement | null>
  play: boolean
  notify: (s: string) => void
}
type Trace = { label: string; result: string; failed?: boolean }
export function usePrototypeLogic({ design, projectId, stage, play, notify }: Args) {
  const initial = useMemo(() => createLogic(design), [design])
  const [current, update] = useState<Logic>()
  const logic = play && current ? current : initial
  const [approval, ask] = useState<Pending>()
  const [running, run] = useState<string>()
  const [trace, record] = useState<Trace>()
  const [debug, show] = useState(false)
  const [catalog, load] = useState<{ id: string; list: Connector[] }>()
  const controller = useRef<AbortController | null>(null)
  const motion = useRef<ReturnType<typeof captureMotion>>(undefined)
  const stop = useRef<(() => void) | undefined>(undefined)
  const connectors = catalog?.id === projectId ? (catalog?.list ?? []) : []
  useEffect(() => {
    if (!projectId) return
    const abort = new AbortController()
    api<Connector[]>('/projects/' + projectId + '/connectors', undefined, 'GET', abort.signal)
      .then((list) => {
        if (!abort.signal.aborted) load({ id: projectId, list })
      })
      .catch(() => {
        if (!abort.signal.aborted) load({ id: projectId, list: [] })
      })
    return () => abort.abort()
  }, [projectId])
  useLayoutEffect(() => {
    if (motion.current) {
      const start = motion.current
      motion.current = undefined
      stop.current = start()
    }
  })
  function cancel() {
    stop.current?.()
    stop.current = undefined
    motion.current = undefined
    controller.current?.abort()
    controller.current = null
  }
  useLayoutEffect(
    () => () => {
      cancel()
    },
    [],
  )
  function reset() {
    cancel()
    update(undefined)
    ask(undefined)
    run(undefined)
    record(undefined)
    show(false)
  }
  useLayoutEffect(() => {
    reset()
  }, [projectId])
  function transition(spec?: Motion) {
    stop.current?.()
    stop.current = undefined
    motion.current = captureMotion(stage.current, spec)
  }
  function apply(layer: Layer, done: () => void) {
    if (controller.current || approval) return
    const action = step(logic, layer)
    if (!action.allowed) {
      notify(action.message || '当前状态不能执行该操作')
      return
    }
    const request = layer.effect?.request
    if (!request) {
      transition(layer.effect?.transition)
      update(action.logic)
      done()
      return
    }
    const params = action.params ?? {}
    const connector = connectors.find((c) => c.id === request.api)
    function finish(response: unknown, problem?: string) {
      const result = settle(action.logic, layer, response, problem)
      const failed = !!problem || !result.allowed
      const feedback = result.message || problem || '返回数据与映射不匹配'
      record({ label: connector?.name ?? request!.api, failed, result: failed ? feedback : '请求成功' })
      transition(layer.effect?.transition)
      update(result.logic)
      if (failed) {
        // Business errors with an explicit recovery state get their own
        // on-canvas message. The monitor keeps the original HTTP diagnostic.
        const machine = layer.effect?.machine
        if (
          !connector ||
          !request?.failure ||
          !machine ||
          !problem?.startsWith('接口返回 HTTP ') ||
          result.logic.states.get(machine) === logic.states.get(machine)
        )
          notify(feedback)
      } else done()
    }
    if (!connector || !projectId) {
      finish(
        undefined,
        projectId ? '未找到接口「' + request.api + '」，请检查项目配置' : '仅登录且有编辑权限的成员可联调',
      )
      return
    }
    if (
      connector.params.length !== Object.keys(params).length ||
      connector.params.some((k) => !Object.hasOwn(params, k))
    ) {
      finish(undefined, '接口参数与项目配置不一致')
      return
    }
    async function send() {
      if (controller.current) return
      ask(undefined)
      const abort = new AbortController()
      controller.current = abort
      run(connector!.name)
      update(action.logic)
      const timer = window.setTimeout(() => abort.abort(), 15000)
      let data: unknown, failure: string | undefined
      try {
        data = await api(
          '/projects/' + projectId + '/connectors/' + request!.api,
          { params },
          'POST',
          abort.signal,
        )
      } catch (err) {
        failure = abort.signal.aborted ? '请求超时，请先核对结果' : message(err)
      } finally {
        clearTimeout(timer)
      }
      if (controller.current !== abort) return
      controller.current = null
      run(undefined)
      finish(data, failure)
    }
    ask({ layer, connector, params, send })
  }
  function edit(layer: Layer, value: string) {
    if (!controller.current) update(input(logic, layer, value))
  }
  const available = !!(design.variables?.length || design.machines?.length || connectors.length)
  const controls = play && available && (
    <button
      type="button"
      title="查看运行状态"
      aria-label="查看运行状态"
      aria-pressed={debug}
      className={'fp-action' + (debug ? ' is-current' : '')}
      onClick={() => show(!debug)}
    >
      <Activity size={17} />
    </button>
  )
  const panel = play && (
    <>
      {debug && (
        <aside className="fp-monitor">
          <header>
            运行状态
            <button title="收起运行状态" onClick={() => show(false)}>
              <X size={15} />
            </button>
          </header>
          {trace && (
            <p data-failed={trace.failed}>
              {trace.label} · {trace.result}
            </p>
          )}
          <dl>
            {design.machines?.map((m) => (
              <div key={m.id}>
                <dt title={m.id}>{m.name}</dt>
                <dd>{logic.states.get(m.id)}</dd>
              </div>
            ))}
            {design.variables?.map((v) => (
              <div key={v.id}>
                <dt title={v.id}>{v.name}</dt>
                <dd>{String(logic.values.get(v.id) ?? '') || '—'}</dd>
              </div>
            ))}
          </dl>
        </aside>
      )}
      {running && (
        <div className="fp-message fp-fetching" role="status">
          <LoaderCircle className="spin" size={14} />
          {running}…
        </div>
      )}
      {approval && (
        <Modal title="确认接口请求" close={() => ask(undefined)}>
          <section className="fp-permission">
            <p>
              <strong>{approval.connector.name}</strong> · {approval.connector.method} /{' '}
              {approval.connector.id}
            </p>
            {approval.connector.description && <p>{approval.connector.description}</p>}
            <p>
              {approval.connector.method === 'POST'
                ? '此操作可能更改接口服务中的数据。重置演示无法撤销。'
                : '即将向项目配置的真实服务发起查询。'}
            </p>
            <dl>
              {Object.entries(approval.params).map(([k, v]) => (
                <div key={k}>
                  <dt>{k}</dt>
                  <dd>{String(v) || '（空）'}</dd>
                </div>
              ))}
            </dl>
            <footer>
              <button className="soft" onClick={() => ask(undefined)}>
                取消
              </button>
              <button className="primary" onClick={approval.send}>
                <ArrowUpRight size={16} />
                确认发送
              </button>
            </footer>
          </section>
        </Modal>
      )}
    </>
  )
  return {
    logic,
    edit,
    apply,
    connectors,
    panel,
    controls,
    reset,
    busy: !!running,
    active: !!current || !!approval || !!running,
    transition,
  }
}
