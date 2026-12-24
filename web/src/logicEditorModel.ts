import type { Connector, Design, Effect, Layer, Machine, RequestAction, Scalar, Variable } from './protoData'

export type Pairs = Record<string, string>

export function compact<T extends object>(fields: T): T {
  return Object.fromEntries(
    Object.entries(fields).filter(([, value]) => value !== undefined && value !== ''),
  ) as T
}

export function withEffect(layer: Layer, patch: Partial<Effect>): Layer {
  const { effect, ...rest } = layer
  const next = compact({ ...effect, ...patch })
  return Object.keys(next).length ? { ...rest, effect: next } : rest
}

export function patchLayer(design: Design, pageId: string, id: string, patch: Partial<Effect>): Design {
  return {
    ...design,
    pages: design.pages.map((p) =>
      p.id !== pageId
        ? p
        : {
            ...p,
            elements: p.elements.map((l) => (l.id === id ? withEffect(l, patch) : l)),
          },
    ),
  }
}

export function nextId(design: Design, base: string) {
  const used = new Set([...(design.variables ?? []), ...(design.machines ?? [])].map((i) => i.id))
  let index = 1
  while (used.has(index === 1 ? base : base + index)) index++
  return index === 1 ? base : base + index
}

export function newVariable(design: Design, initial: Scalar, base = 'value', name = '新变量'): Variable {
  return { id: nextId(design, base), name, initial }
}

export function newMachine(design: Design, kind: 'request' | 'toggle' | 'blank'): Machine {
  const base = { id: nextId(design, 'flow') }
  if (kind === 'blank') return { ...base, name: '新流程', initial: '初始', states: ['初始'], rules: [] }
  if (kind === 'toggle')
    return {
      ...base,
      name: '开关',
      initial: '关闭',
      states: ['关闭', '开启'],
      rules: [
        { from: '关闭', event: '切换', to: '开启' },
        { from: '开启', event: '切换', to: '关闭' },
      ],
    }
  return {
    ...base,
    name: '请求与重试',
    initial: '待提交',
    states: ['待提交', '提交中', '已完成', '失败'],
    rules: [
      { from: '待提交', event: '提交', to: '提交中' },
      { from: '失败', event: '提交', to: '提交中' },
      { from: '提交中', event: '成功', to: '已完成' },
      { from: '提交中', event: '失败', to: '失败' },
    ],
  }
}

// Preserve sibling settings (for example, navigation and motion) when applying a preset.
export function preset(
  design: Design,
  page: string,
  layer: Layer,
  kind: 'counter' | 'toggle' | 'input' | 'number' | 'request',
): Design {
  if (kind === 'request') {
    if (!layer.effect?.request) return design
    const machine = newMachine(design, 'request')
    return patchLayer({ ...design, machines: [...(design.machines ?? []), machine] }, page, layer.id, {
      machine: machine.id,
      event: '提交',
      request: { ...layer.effect.request, success: '成功', failure: '失败' },
    })
  }
  const v =
    kind === 'counter'
      ? newVariable(design, 0, 'count', '点击次数')
      : kind === 'toggle'
        ? newVariable(design, false, 'isOn', '开关状态')
        : kind === 'input'
          ? newVariable(design, '', 'field', '输入内容')
          : newVariable(design, 0, 'amount', '输入数值')
  const patch: Partial<Effect> =
    kind === 'input' || kind === 'number'
      ? { bind: v.id }
      : {
          set: { ...layer.effect?.set, [v.id]: kind === 'counter' ? v.id + ' + 1' : '!' + v.id },
          text: kind === 'counter' ? "'次数 ' + " + v.id : v.id + " ? '已开启' : '已关闭'",
        }
  return patchLayer({ ...design, variables: [...(design.variables ?? []), v] }, page, layer.id, patch)
}

export function renameState(machine: Machine, index: number, next: string): Machine {
  const source = machine.states[index]
  return {
    ...machine,
    initial: machine.initial === source ? next : machine.initial,
    states: machine.states.map((s, i) => (i === index ? next : s)),
    rules: machine.rules.map((r) => ({
      ...r,
      from: r.from === source ? next : r.from,
      to: r.to === source ? next : r.to,
    })),
  }
}

export function changeEventMachine(effect: Effect, id: string, event?: string): Partial<Effect> {
  const { success: _, failure: __, ...request } = effect.request ?? {}
  return {
    machine: id || undefined,
    event: id ? event : undefined,
    request: effect.request ? (request as RequestAction) : undefined,
  }
}

export function putPair(pairs: Pairs | undefined, key: string, value?: string): Pairs | undefined {
  const next = { ...pairs, [key]: value }
  if (value === undefined) delete next[key]
  return Object.keys(next).length ? (next as Pairs) : undefined
}

/** Return a useful location before allowing an identifier to be changed or deleted. */
export function usedBy(design: Design, item: Variable | Machine, refs: (s: string) => string[]) {
  const { id } = item
  if (
    !id ||
    [...(design.variables ?? []), ...(design.machines ?? [])].filter((v) => v.id === id).length !== 1
  )
    return
  function reads(source?: string) {
    if (!source) return false
    try {
      return refs(source).includes(id)
    } catch {
      return false
    }
  }
  const assigns = (fields?: Pairs) =>
    !!fields && (Object.hasOwn(fields, id) || Object.values(fields).some(reads))
  for (const page of design.pages)
    for (const layer of page.elements) {
      const e = layer.effect
      if (!e) continue
      const r = e.request
      if (
        e.bind === id ||
        e.machine === id ||
        reads(e.text) ||
        reads(e.show) ||
        reads(e.enable) ||
        assigns(e.set) ||
        r?.error === id ||
        Object.hasOwn(r?.map ?? {}, id) ||
        Object.values(r?.params ?? {}).some(reads)
      )
        return page.name + ' · ' + (layer.text || layer.id).slice(0, 30)
    }
  for (const m of design.machines ?? []) {
    if (m === item) continue
    const n = m.rules.findIndex((rule) => reads(rule.guard) || assigns(rule.set))
    if (n >= 0) return m.name + ' · 规则 ' + (n + 1)
  }
}

export function adjustRule(machine: Machine, index: number, action: 'remove' | 'up' | 'down') {
  const rules = machine.rules.slice()
  const [rule] = rules.splice(index, 1)
  if (action !== 'remove') rules.splice(index + (action === 'up' ? -1 : 1), 0, rule)
  return { ...machine, rules }
}

// Unknown connectors are allowed while prototyping. A known connector is strict.
export function connectorIssue(design: Design, connectors: Connector[], base: Design) {
  const known = new Map(connectors.map((c) => [c.id, c]))
  if (!known.size) return
  for (const p of design.pages) {
    const old = base.pages.find((page) => page.id === p.id)
    if (old === p) continue
    for (const l of p.elements) {
      const req = l.effect?.request
      if (
        !req ||
        !known.has(req.api) ||
        old?.elements.find((item) => item.id === l.id)?.effect?.request === req
      )
        continue
      const c = known.get(req.api)!
      const at = p.name + ' · ' + (l.text || l.id).slice(0, 28) + ' · ' + c.name
      const missing = c.params.find(
        (name) => !Object.hasOwn(req.params ?? {}, name) || !req.params?.[name]?.trim(),
      )
      if (missing) return at + ' 需要填写参数「' + missing + '」'
      const extra = Object.keys(req.params ?? {}).find((name) => !c.params.includes(name))
      if (extra) return at + ' 不再接收参数「' + extra + '」'
    }
  }
}
