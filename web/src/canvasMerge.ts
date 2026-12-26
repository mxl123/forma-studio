import type { Behavior, Design, Effect, Machine, Motion, Rule, Visibility } from './protoData'
import { validateLogic } from './logic.ts'
import { guideSummary } from './designGuide.ts'
export type Decision = 'mine' | 'team'
export type Comparison = { path: string; mine: string; team: string }
export type Collision = Comparison & { full?: boolean; differences?: Comparison[]; reason?: string }
const behaviorNames: Record<Behavior['kind'], string> = {
  option: '选项',
  count: '已选数量',
  hint: '选择提示',
  submit: '提交',
  discard: '放弃修改',
  reset: '重置',
  values: '当前选择',
  saved: '已提交的选择',
  clear: '清空',
}
const conditionNames: Record<Visibility['condition'], string> = {
  selected: '选中指定项',
  unselected: '未选中指定项',
  valid: '可以提交',
  invalid: '不能提交',
  changed: '有未提交的修改',
  unchanged: '无未提交的修改',
  empty: '未选择任何项',
  filled: '已选择至少一项',
}
const labels: Record<string, string> = {
  animation: '图层动画',
  name: '页面名称',
  hidden: '隐藏',
  locked: '锁定',
  groupId: '图层组合',
  text: '文字',
  link: '跳转',
  src: '图片',
  x: '横坐标',
  y: '纵坐标',
  w: '宽度',
  h: '高度',
  bg: '背景色',
  color: '颜色',
  icon: '图标',
  size: '大小',
  align: '对齐',
  weight: '字重',
  radius: '圆角',
  width: '页面宽度',
  height: '页面高度',
  device: '设备',
  behavior: '交互行为',
  visibleWhen: '显示条件',
  min: '最少可选数量',
  max: '最多可选数量',
  activeBg: '选中背景色',
  activeColor: '选中文字颜色',
  requireChange: '修改后才可提交',
  show: '显示条件',
  enable: '启用条件',
  transition: '转场动效',
  kind: '转场方式',
  duration: '时长',
  effect: '交互逻辑',
  states: '状态列表',
  rules: '转换规则与顺序',
}

const motions: Record<Motion['kind'], string> = {
  fade: '淡入淡出',
  left: '向左滑动',
  right: '向右滑动',
  up: '向上滑动',
  down: '向下滑动',
  scale: '缩放',
}
const category = { groups: '选择组', variables: '变量', machines: '状态机' }
function named(id: string, name?: string) {
  return name && name !== id ? name + '（' + id + '）' : id
}

// Resolve the stable path against the common base first, even on rename or deletion.
export function conflictLabel(path: string, ...designs: Design[]) {
  if (path === '/guide') return '开发用的设计稿'
  const [, collection, id, key, layer, field, child, attr] = path.split('/')
  if (!id) return path
  if (collection === 'variables' || collection === 'machines' || collection === 'groups') {
    const kind = category[collection]
    if (id === '顺序') return kind + '顺序'
    const item = designs.map((d) => d[collection]?.find((v) => v.id === id)).find(Boolean)
    let fieldName = labels[key] || key
    if (key === 'name') fieldName = kind + '名称'
    if (key === 'initial') fieldName = collection === 'variables' ? '初始值' : '初始状态'
    return [kind, named(id, item?.name), fieldName].filter(Boolean).join(' · ')
  }
  if (id === '顺序') return '页面顺序'
  const pages = designs.map((d) => d.pages.find((p) => p.id === id))
  const page = pages.find(Boolean)
  const title = page?.name || id
  if (layer === '顺序') return title + ' · 图层顺序'
  const item = layer && pages.map((p) => p?.elements.find((l) => l.id === layer)).find(Boolean)
  const text = item && (item.name || item.text)?.trim().replace(/\s+/g, ' ')
  const short = text && text.length > 32 ? [...text].slice(0, 30).join('') + '…' : text
  const layerName = layer && named(layer, short || (item && item.icon) || undefined)
  const name = field || key
  return [
    title,
    layerName,
    name === 'elements' ? '图层' : name === 'name' && layer ? '图层名称' : labels[name] || name,
    child === 'text' ? '动态文字' : labels[child] || child,
    labels[attr] || attr,
  ]
    .filter(Boolean)
    .join(' · ')
}

function assignments(pairs?: Record<string, string>) {
  return Object.entries(pairs ?? {})
    .map(([key, source]) => key + ' ← ' + source)
    .join('，')
}
function rules(rows: Rule[]) {
  return rows.length
    ? rows
        .map((r, i) =>
          [
            '第 ' + (i + 1) + ' 条　' + r.from + ' → ' + r.to,
            '事件「' + r.event + '」',
            r.guard ? '条件 ' + r.guard : '无条件',
            assignments(r.set),
          ]
            .filter(Boolean)
            .join(' · '),
        )
        .join('\n')
    : '无转换规则'
}
function motion(m: Motion) {
  return motions[m.kind] + ' · ' + m.duration + ' 毫秒'
}
function effect(e: Effect, design: Design) {
  const r = e.request
  const machine = e.machine && design.machines?.find((m) => m.id === e.machine)
  return [
    e.bind && '输入变量 ' + e.bind,
    e.show && '显示条件 ' + e.show,
    e.enable && '启用条件 ' + e.enable,
    e.text && '动态文字 ' + e.text,
    e.set && '赋值 ' + (assignments(e.set) || '无'),
    e.machine &&
      '状态机 ' + named(e.machine, machine ? machine.name : undefined) + ' · 事件「' + e.event + '」',
    r && '请求 ' + r.api,
    r?.params && '请求参数 ' + (assignments(r.params) || '无'),
    r?.map && '响应回填 ' + (assignments(r.map) || '无'),
    r?.success && '成功事件「' + r.success + '」',
    r?.failure && '失败事件「' + r.failure + '」',
    r?.error && '错误变量 ' + r.error,
    e.transition && '转场 ' + motion(e.transition),
  ]
    .filter(Boolean)
    .join('\n')
}
function initial(value: unknown) {
  if (typeof value === 'string') return '文字「' + value + '」'
  if (typeof value === 'boolean') return '布尔值 ' + String(value)
  return '数字 ' + String(value)
}

// Keep the original text for expansion. A fixed prefix would hide late edits
// in long inputs and in ordered lists whose first rules are identical.
export function conflictPreview(text: string, other: string) {
  if (text.length <= 200) return text
  let at = 0
  while (at < text.length && text[at] === other[at]) at++
  const line = at ? text.lastIndexOf('\n', at - 1) + 1 : 0
  let start = Math.max(line, at - 62)
  if (start && /[\uDC00-\uDFFF]/.test(text[start])) start--
  const excerpt = text.slice(start, start + 200).replace(/[\uD800-\uDBFF]$/, '')
  return (start ? '…' : '') + excerpt + (start + excerpt.length < text.length ? '…' : '')
}

const describe = (value: unknown, design: Design, path: string) => {
  if (path === '/guide') return guideSummary(value as Design['guide'], true)
  if (value === undefined) return '已移除'
  if (path.endsWith('/animation')) return JSON.stringify(value)
  const [, collection, , key] = path.split('/')
  if (collection === 'variables') {
    if (key === 'initial') return initial(value)
    if (!key && !Array.isArray(value)) {
      const v = value as { initial: unknown; name: string }
      return v.name + ' · 初始值 ' + initial(v.initial)
    }
  }
  if (collection === 'machines') {
    if (key === 'rules') return rules(value as Rule[])
    if (!key && !Array.isArray(value)) {
      const m = value as Machine
      return [m.name + ' · 初始状态 ' + m.initial, '状态 ' + m.states.join('、'), rules(m.rules)].join('\n')
    }
  }
  if (Array.isArray(value)) return value.length ? value.join(' → ') : '空列表'
  if (effectPath.test(path)) return effect(value as Effect, design)
  if (path.endsWith('/effect/transition')) return motion(value as Motion)
  if (path.endsWith('/effect/transition/kind')) return motions[value as Motion['kind']]
  if (path.endsWith('/effect/transition/duration')) return value + ' 毫秒'
  if (typeof value === 'object' && value !== null) {
    const item = value as Dict
    if (item.group && (item.kind || item.condition)) {
      const b = value as Behavior | Visibility
      const name = design.groups?.find((g) => g.id === b.group)?.name ?? b.group
      if ('condition' in b) return [name, conditionNames[b.condition], b.value].filter(Boolean).join(' · ')
      return [behaviorNames[b.kind], name, b.value, b.initial && '默认选中'].filter(Boolean).join(' · ')
    }
    return [
      item.text || item.name || item.id || '未命名',
      item.effect && effect(item.effect as Effect, design),
    ]
      .filter(Boolean)
      .join('\n')
  }
  if (typeof value === 'boolean') return value ? '开启' : '关闭'
  return String(value).startsWith('data:image/') ? '嵌入图片' : String(value) || '空值'
}
type Item = { id: string }
type Dict = Record<string, unknown>
export const equalDesign = (a: unknown, b: unknown): boolean => {
  if (Object.is(a, b)) return true
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b))
    return false
  const keys = Object.keys(a)
  return (
    keys.length === Object.keys(b).length &&
    keys.every((k) => Object.hasOwn(b, k) && equalDesign((a as Dict)[k], (b as Dict)[k]))
  )
}

// Validate constraints that can fail even when both input designs are valid.
// An option mirrored across pages counts once if any copy is initially on.
function compatibleGroups(design: Design) {
  const groups = new Map<string, { max: number; initial: Set<string> }>()
  for (const g of design.groups ?? []) {
    if (groups.has(g.id) || groups.size >= 64 || g.min > g.max) return false
    groups.set(g.id, { max: g.max, initial: new Set() })
  }
  for (const page of design.pages) {
    for (const layer of page.elements) {
      if (layer.visibleWhen && !groups.has(layer.visibleWhen.group)) return false
      const b = layer.behavior
      if (!b) continue
      const g = groups.get(b.group)
      if (!g) return false
      if (b.kind === 'option' && b.initial) {
        g.initial.add(b.value ?? layer.id)
        if (g.initial.size > g.max) return false
      }
    }
  }
  return true
}

const geometryConflict = '页面、尺寸或跳转不兼容，请选择一份完整画布'
const interactionConflict = '交互配置不兼容，请选择一份完整画布'
const effectPath = /^\/pages\/[^/]+\/elements\/[^/]+\/effect$/
function action(value: unknown) {
  const e = value as Effect
  return [e.bind, e.machine, e.event, e.request, e.set]
}

// Each group, page and layer has a stable ID. Resolve a collision only at the
// affected field. Deleting a changed object and divergent order are conflicts.
export function mergeCanvas(
  base: Design,
  mine: Design,
  team: Design,
  choice?: Decision | Record<string, Decision>,
) {
  const conflicts: Collision[] = []
  function whole(path: string, reason?: string) {
    const take = typeof choice === 'object' ? choice[path] : choice
    return {
      design: take === 'team' ? team : mine,
      conflicts: [
        { path, mine: '我的完整画布', team: '团队的完整画布', full: true, differences: conflicts, reason },
      ],
    }
  }
  // A per-field decision can expose an incompatibility on the second pass.
  // Honour the subsequent explicit whole-design choice even on a fresh pass.
  if (typeof choice === 'object') {
    for (const path of [geometryConflict, interactionConflict]) if (choice[path]) return whole(path)
  }
  function conflict(path: string, a: unknown, b: unknown) {
    conflicts.push({ path, mine: describe(a, mine, path), team: describe(b, team, path) })
    const take = typeof choice === 'object' ? choice[path] : choice
    return take === 'team' ? b : a
  }
  function visit(path: string, o: unknown, a: unknown, b: unknown): unknown {
    if (equalDesign(o, a) || equalDesign(a, b)) return b
    if (equalDesign(o, b)) return a
    // A node or version is only meaningful in its own file.
    if (path === '/guide') return conflict(path, a, b)
    // Optional collections can receive their first entries concurrently.
    if (path === '/groups' || path === '/variables' || path === '/machines') {
      o ??= []
      a ??= []
      b ??= []
    }
    // Machine rules and state lists are ordered and have no stable row IDs.
    if (/^\/machines\/[^/]+\/(states|rules)$/.test(path)) return conflict(path, a, b)
    // Motion and caption edits can coexist with changes to the action.
    // Never mix two different action definitions on the same control.
    if (effectPath.test(path) && a && b) {
      o ??= {}
      const [before, ours, theirs] = [o, a, b].map(action)
      if (!equalDesign(before, ours) && !equalDesign(before, theirs) && !equalDesign(ours, theirs))
        return conflict(path, a, b)
    }
    // Each binding or visibility rule is atomic. Mixing its group and value
    // across edits could silently select or test a different option.
    if (/^\/pages\/[^/]+\/elements\/[^/]+\/(behavior|visibleWhen|animation)$/.test(path))
      return conflict(path, a, b)
    if (Array.isArray(o) && Array.isArray(a) && Array.isArray(b)) {
      const [x, y, z] = [o, a, b].map((entries) => new Map<string, Item>(entries.map((v) => [v.id, v])))
      const items = new Map<string, unknown>()
      for (const id of new Set([...x.keys(), ...y.keys(), ...z.keys()])) {
        const v = visit(path + '/' + id, x.get(id), y.get(id), z.get(id))
        if (v !== undefined) items.set(id, v)
      }
      const common = (m: Map<string, Item>) => [...m.keys()].filter((k) => x.has(k) && y.has(k) && z.has(k))
      const [original, ours, theirs] = [x, y, z].map(common)
      const order =
        equalDesign(original, ours) || equalDesign(ours, theirs)
          ? theirs
          : equalDesign(original, theirs)
            ? ours
            : (conflict(path + '/顺序', ours, theirs) as string[])
      const ids = order.slice()
      for (const list of [z, y]) {
        let prev: string | undefined
        for (const id of list.keys()) {
          if (!items.has(id)) continue
          if (!ids.includes(id)) ids.splice(prev === undefined ? 0 : ids.indexOf(prev) + 1, 0, id)
          prev = id
        }
      }
      return ids.map((id) => items.get(id))
    }
    if (o && a && b && typeof o === 'object' && typeof a === 'object' && typeof b === 'object') {
      const result: Dict = {}
      for (const key of new Set([...Object.keys(o), ...Object.keys(a), ...Object.keys(b)])) {
        const v = visit(path + '/' + key, (o as Dict)[key], (a as Dict)[key], (b as Dict)[key])
        if (v !== undefined) result[key] = v
      }
      return result
    }
    return conflict(path, a, b)
  }
  const design = visit('', base, mine, team) as Design
  // Deleting a group also removes its bindings. A competing group edit or
  // two different definitions for a new ID cannot be resolved independently.
  const issue = validateLogic(design)
  if (
    conflicts.some(
      (c) =>
        /^\/groups\/[a-zA-Z0-9_-]+$/.test(c.path) ||
        /^\/(variables|machines)\//.test(c.path) ||
        /^\/pages\/[^/]+\/elements\/[^/]+\/effect(?:\/|$)/.test(c.path),
    ) ||
    !compatibleGroups(design) ||
    issue
  )
    return whole(interactionConflict, issue)
  const ids = new Set(design.pages.map((p) => p.id))
  // A simultaneous page deletion and new link can make a structurally
  // merged design invalid. Let the user choose an intact design in this case.
  if (
    !ids.size ||
    ids.size > 50 ||
    design.pages.some(
      (p) =>
        p.elements.length > 300 ||
        p.elements.some((l) => (l.link && !ids.has(l.link)) || l.x + l.w > p.width || l.y + l.h > p.height),
    )
  )
    return whole(geometryConflict)
  return { design, conflicts }
}
