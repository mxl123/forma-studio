import type { Design, Layer, Machine, RequestAction, Scalar } from './protoData'
import { checkExpression, evaluate, references, validIdentifier, validScalar } from './expressions.ts'

type Values = ReadonlyMap<string, Scalar>
type Assignments = Record<string, string>
export type Logic = {
  initial: Values
  machines: ReadonlyMap<string, Machine>
  values: Values
  states: ReadonlyMap<string, string>
  // Only explicitly bound number fields can have incomplete editing text.
  drafts: ReadonlyMap<string, string>
  declarations: Values
  context: Values
  origin?: string
}
type Result = { logic: Logic; allowed: boolean; message?: string; params?: Record<string, Scalar> }
const stateName = /^[\p{Script=Han}A-Za-z0-9_-]{1,40}$/u
const forbidden = new Set(['__proto__', 'constructor', 'prototype'])
const apiName = (name: string) =>
  typeof name === 'string' && /^[A-Za-z_][A-Za-z0-9_-]{0,63}$/.test(name) && !forbidden.has(name)
const index = /^(0|[1-9]\d{0,8})$/
const message = (e: unknown) => (e instanceof Error ? e.message : '交互配置错误')

function segments(path: string) {
  const parts = path.split('.')
  if (
    path.length > 256 ||
    parts.length > 16 ||
    parts.some(
      (part) => forbidden.has(part) || (!/^[A-Za-z_][A-Za-z0-9_-]*$/.test(part) && !index.test(part)),
    )
  )
    throw Error('请填写有效的响应路径，例如 items.0.title')
  return parts
}

export function createLogic(design: Design): Logic {
  const initial = new Map(design.variables?.map((v) => [v.id, v.initial]))
  const machines = new Map(design.machines?.map((m) => [m.id, m]))
  const states = new Map(design.machines?.map((m) => [m.id, m.initial]))
  const declarations = new Map([...initial, ...states])
  return {
    initial,
    machines,
    values: initial,
    states,
    drafts: new Map(),
    declarations,
    context: declarations,
  }
}

function entries(fields?: Assignments) {
  const list = Object.entries(fields ?? {})
  if (list.length > 32) throw Error('一次最多设置 32 项')
  return list
}

function checkSet(logic: Logic, set?: Assignments) {
  for (const [id, source] of entries(set)) {
    if (!logic.initial.has(id)) throw Error('找不到赋值目标「' + id + '」')
    if (checkExpression(source, logic.context) !== typeof logic.initial.get(id))
      throw Error('变量「' + id + '」的赋值类型与初始值不同')
  }
}
function checkRequest(logic: Logic, req: RequestAction) {
  if (!apiName(req.api)) throw Error('请填写有效的接口标识')
  for (const [key, source] of entries(req.params)) {
    if (!apiName(key)) throw Error('无效的请求参数名「' + key + '」')
    checkExpression(source, logic.declarations)
  }
  for (const [id, path] of entries(req.map)) {
    if (!logic.initial.has(id)) throw Error('找不到接收响应的变量「' + id + '」')
    segments(path)
  }
  if (
    req.error !== undefined &&
    (typeof logic.initial.get(req.error) !== 'string' || Object.hasOwn(req.map ?? {}, req.error))
  )
    throw Error('错误提示需要一个独立的文字变量')
}

const checkBoolean = (source: string | undefined, context: Values) => {
  if (source !== undefined && checkExpression(source, context) !== 'boolean') throw Error('条件需要布尔值')
}

function checkLayer(logic: Logic, layer: Layer) {
  const e = layer.effect
  if (!e) return
  if (!Object.values(e).some((v) => v !== undefined)) throw Error('请先设置至少一项交互')
  checkBoolean(e.show, logic.context)
  checkBoolean(e.enable, logic.context)
  if (e.text !== undefined) checkExpression(e.text, logic.context)
  if (e.bind !== undefined) {
    const type = typeof logic.initial.get(e.bind)
    if (layer.type !== 'input' || (type !== 'string' && type !== 'number'))
      throw Error('输入框只能绑定文字或数字变量')
    if (e.set || e.request || e.machine || layer.link || layer.behavior)
      throw Error('绑定输入框不能同时设置点击行为')
  }
  checkSet(logic, e.set)
  if (e.request) checkRequest(logic, e.request)
  if ((e.machine === undefined) !== (e.event === undefined)) throw Error('请同时指定状态机和触发事件')
  for (const event of [e.event, e.request?.success, e.request?.failure]) {
    if (event === undefined) continue
    const machine = e.machine && logic.machines.get(e.machine)
    if (!machine) throw Error('请指定已存在的状态机')
    if (!machine.rules.some((r) => r.event === event)) throw Error('状态机没有事件「' + event + '」')
  }
  if (e.transition) {
    const { kind, duration } = e.transition
    if (!['fade', 'left', 'right', 'up', 'down', 'scale'].includes(kind)) throw Error('不支持的转场方式')
    if (!Number.isInteger(duration) || duration < 80 || duration > 1200)
      throw Error('转场时长应为 80 至 1200 毫秒的整数')
  }
}

// Check all branches without running arithmetic or contacting a connector.
// The same preflight protects inspector saves and three-way canvas merges.
export function validateLogic(design: Design): string | undefined {
  let location = ''
  try {
    const { variables = [], machines = [] } = design
    if (variables.length > 128 || machines.length > 32) throw Error('最多可设置 128 个变量和 32 个状态机')
    const names = new Set<string>()
    for (const item of [...variables, ...machines]) {
      location = item.name || item.id
      if (!validIdentifier(item.id))
        throw Error('标识须由英文字母、数字或下划线组成，不能以数字开头或使用保留字，最长 40 字')
      if (names.has(item.id)) throw Error('变量与状态机的标识不能重复')
      names.add(item.id)
      if (!item.name.trim() || [...item.name].length > 60) throw Error('名称应为 1 至 60 字')
      if (!validScalar(item.initial)) throw Error('初值须为有效数字、布尔值或不超过 5000 字的文字')
    }
    const logic = createLogic(design)
    for (const machine of machines) {
      location = machine.name
      const states = new Set(machine.states)
      if (
        !states.size ||
        states.size > 64 ||
        states.size !== machine.states.length ||
        machine.states.some((s) => !stateName.test(s))
      )
        throw Error(
          '请设置 1 至 64 个不同的状态名，每个名称最多 40 字，可用汉字、英文字母、数字、短横线和下划线',
        )
      if (!states.has(machine.initial)) throw Error('初始状态不存在')
      if (machine.rules.length > 256) throw Error('每个状态机最多 256 条转换规则')
      for (const [i, rule] of machine.rules.entries()) {
        location = machine.name + ' · 第 ' + (i + 1) + ' 条规则'
        if (!states.has(rule.from) || !states.has(rule.to)) throw Error('转换的起点或终点不存在')
        if (!stateName.test(rule.event))
          throw Error('事件名应为 1 至 40 字，可用汉字、英文字母、数字、短横线和下划线')
        checkBoolean(rule.guard, logic.context)
        checkSet(logic, rule.set)
      }
    }
    for (const page of design.pages)
      for (const layer of page.elements) {
        if (!layer.effect) continue
        location = (page.name || page.id) + ' · ' + (layer.text?.slice(0, 24) || layer.id)
        checkLayer(logic, layer)
      }
  } catch (e) {
    return location ? location + ' · ' + message(e) : message(e)
  }
}

function read(logic: Logic, source: string) {
  try {
    return evaluate(source, logic.context, logic.declarations)
  } catch (error) {
    if (logic.drafts.size) {
      const missing = references(source).find((id) => logic.drafts.has(id) && !logic.values.has(id))
      if (missing) throw Error('请为「' + missing + '」填写有效数字')
    }
    throw error
  }
}
function condition(logic: Logic, source?: string) {
  if (source === undefined) return true
  const value = read(logic, source)
  if (typeof value !== 'boolean') throw Error('条件需要布尔值')
  return value
}

export function display(
  logic: Logic,
  layer: Layer,
): { show: boolean; enabled: boolean; interactive: boolean; text?: string } {
  const e = layer.effect
  if (!e) return { show: true, enabled: true, interactive: false }
  const interactive = !!(e?.machine || e?.request || Object.keys(e?.set ?? {}).length)
  let show = false,
    enabled = false
  try {
    show = condition(logic, e?.show)
    enabled = show && condition(logic, e?.enable)
  } catch {
    // A field whose own condition needs its unfinished number must remain
    // editable so the user can finish typing it. Other controls fail closed.
    if (invalidInput(logic, layer)) show = enabled = true
  }
  if (e?.text === undefined) return { show, enabled, interactive }
  try {
    return { show, enabled, interactive, text: String(read(logic, e.text)) }
  } catch {
    return { show, enabled, interactive, text: '—' }
  }
}

export function inputValue(logic: Logic, layer: Layer): string {
  const id = layer.effect?.bind
  return id ? (logic.drafts.get(id) ?? String(logic.values.get(id) ?? '')) : ''
}
export function invalidInput(logic: Logic, layer: Layer): boolean {
  const id = layer.effect?.bind
  return !!id && !logic.values.has(id)
}
export function input(logic: Logic, layer: Layer, value: string): Logic {
  const id = layer.effect?.bind
  if (!id || layer.type !== 'input' || !validScalar(value) || !display(logic, layer).enabled) return logic
  const type = typeof logic.initial.get(id)
  if (type !== 'number' && type !== 'string') return logic
  const values = new Map(logic.values)
  const drafts = new Map(logic.drafts)
  if (type === 'number') {
    // Preserve partial text ('-', '1.', leading zeros). Remove the previous
    // number from the expression context until a new valid number is typed.
    drafts.set(id, value)
    const n = Number(value)
    if (/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(value) && validScalar(n)) values.set(id, n)
    else values.delete(id)
  } else values.set(id, value)
  return { ...logic, values, drafts, context: new Map([...values, ...logic.states]) }
}

function update(logic: Logic, changes: [string, Scalar][]): Logic {
  if (!changes.length) return logic
  const values = new Map(logic.values)
  const drafts = new Map(logic.drafts)
  for (const [id, value] of changes) {
    if (!validScalar(value) || typeof logic.initial.get(id) !== typeof value)
      throw Error('变量「' + id + '」的值与初始类型不符或超出范围')
    values.set(id, value)
    drafts.delete(id)
  }
  return { ...logic, values, drafts, context: new Map([...values, ...logic.states]) }
}
const assign = (logic: Logic, set?: Assignments) =>
  update(
    logic,
    entries(set).map(([id, source]) => [id, read(logic, source)]),
  )
function move(logic: Logic, id: string, state: string): Logic {
  const states = new Map(logic.states).set(id, state)
  return { ...logic, states, context: new Map([...logic.values, ...states]) }
}
function dispatch(logic: Logic, id: string | undefined, event: string | undefined): Logic {
  if (event === undefined) return logic
  const machine = id && logic.machines.get(id)
  if (!machine) throw Error('找不到指定的状态机')
  const from = logic.states.get(machine.id)
  const rule = machine.rules.find((r) => r.from === from && r.event === event && condition(logic, r.guard))
  if (!rule) throw Error('当前状态无法执行「' + event + '」')
  if (!machine.states.includes(rule.to)) throw Error('目标状态不存在')
  return move(assign(logic, rule.set), machine.id, rule.to)
}

function clearResponse(logic: Logic, request: RequestAction, error = '') {
  const updates: [string, Scalar][] = entries(request.map).map(([id]) => [id, logic.initial.get(id)!])
  if (request.error) updates.push([request.error, error])
  return update(logic, updates)
}

export function step(logic: Logic, layer: Layer): Result {
  const effect = layer.effect
  if (!effect) return { logic, allowed: true }
  try {
    if (!condition(logic, effect.show) || !condition(logic, effect.enable)) return { logic, allowed: false }
    if (effect.machine && !effect.event) throw Error('未指定触发事件')
    let next = assign(logic, effect.set)
    next = dispatch(next, effect.machine, effect.event)
    const request = effect.request
    if (!request) return { logic: next, allowed: true }
    checkRequest(next, request)
    const params = Object.fromEntries(
      entries(request.params).map(([key, source]) => [key, read(next, source)]),
    )
    next = clearResponse(next, request)
    const origin = effect.machine ? logic.states.get(effect.machine) : undefined
    return { logic: { ...next, origin }, allowed: true, params }
  } catch (e) {
    return { logic, allowed: false, message: message(e) }
  }
}

// Only traverse own JSON data properties. Never read inherited members or
// invoke an accessor. An absent or non-scalar field fails the whole mapping.
function field(response: unknown, path: string): Scalar {
  let current = response
  for (const key of segments(path)) {
    if (!current || typeof current !== 'object' || (Array.isArray(current) && !index.test(key)))
      throw Error('响应中找不到「' + path + '」')
    const descriptor = Object.getOwnPropertyDescriptor(current, key)
    if (!descriptor || !Object.hasOwn(descriptor, 'value')) throw Error('响应中找不到「' + path + '」')
    current = descriptor.value
  }
  if (!validScalar(current)) throw Error('响应字段「' + path + '」需要文字、数字或布尔值')
  return current
}

export function settle(logic: Logic, layer: Layer, response: unknown, error?: string): Result {
  const { request, machine } = layer.effect ?? {}
  if (!request) return { logic, allowed: false, message: '未配置请求' }
  const { origin, ...base } = logic
  try {
    if (error !== undefined) throw Error(error || '请求失败')
    const changes: [string, Scalar][] = entries(request.map).map(([id, path]) => [id, field(response, path)])
    if (request.error) changes.push([request.error, ''])
    const next = dispatch(update(base, changes), machine, request.success)
    return { logic: next, allowed: true }
  } catch (e) {
    const reason = message(e).slice(0, 5000)
    let failed: Logic = base
    try {
      failed = clearResponse(base, request, reason)
      if (request.failure !== undefined)
        return { logic: dispatch(failed, machine, request.failure), allowed: false, message: reason }
    } catch (issue) {
      if (machine && origin) failed = move(failed, machine, origin)
      return { logic: failed, allowed: false, message: reason + ' · ' + message(issue) }
    }
    if (machine && origin) failed = move(failed, machine, origin)
    return { logic: failed, allowed: false, message: reason }
  }
}
