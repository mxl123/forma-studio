import type { Behavior, Design, Visibility } from './protoData'
export type Decision = 'mine' | 'team'
export type Collision = { path: string; mine: string; team: string; full?: boolean }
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
const describe = (value: unknown, design: Design) => {
  if (value === undefined) return '已移除'
  if (Array.isArray(value)) return value.slice(0, 10).join(' → ')
  if (typeof value === 'object' && value !== null) {
    const item = value as Dict
    if (item.group && (item.kind || item.condition)) {
      const b = value as Behavior | Visibility
      const name = design.groups?.find((g) => g.id === b.group)?.name ?? b.group
      if ('condition' in b) return [name, conditionNames[b.condition], b.value].filter(Boolean).join(' · ')
      return [behaviorNames[b.kind], name, b.value, b.initial && '默认选中'].filter(Boolean).join(' · ')
    }
    return String(item.text || item.name || item.id || '保留内容')
  }
  if (typeof value === 'boolean') return value ? '开启' : '关闭'
  return String(value).startsWith('data:image/') ? '嵌入图片' : String(value).slice(0, 180) || '空值'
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

// Each group, page and layer has a stable ID. Resolve a collision only at the
// affected field. Deleting a changed object and divergent order are conflicts.
export function mergeCanvas(
  base: Design,
  mine: Design,
  team: Design,
  choice?: Decision | Record<string, Decision>,
) {
  const conflicts: Collision[] = []
  function whole(path: string) {
    const take = typeof choice === 'object' ? choice[path] : choice
    return {
      design: take === 'team' ? team : mine,
      conflicts: [{ path, mine: '我的完整画布', team: '团队的完整画布', full: true }],
    }
  }
  // A per-field decision can expose an incompatibility on the second pass.
  // Honour the subsequent explicit whole-design choice even on a fresh pass.
  if (typeof choice === 'object') {
    for (const path of [geometryConflict, interactionConflict]) if (choice[path]) return whole(path)
  }
  function conflict(path: string, a: unknown, b: unknown) {
    conflicts.push({ path, mine: describe(a, mine), team: describe(b, team) })
    const take = typeof choice === 'object' ? choice[path] : choice
    return take === 'team' ? b : a
  }
  function visit(path: string, o: unknown, a: unknown, b: unknown): unknown {
    if (equalDesign(o, a) || equalDesign(a, b)) return b
    if (equalDesign(o, b)) return a
    // The first two groups in a legacy canvas may be added concurrently.
    if (path === '/groups') {
      o ??= []
      a ??= []
      b ??= []
    }
    // Each binding or visibility rule is atomic. Mixing its group and value
    // across edits could silently select or test a different option.
    if (/^\/pages\/[^/]+\/elements\/[^/]+\/(behavior|visibleWhen)$/.test(path)) return conflict(path, a, b)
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
  if (conflicts.some((c) => /^\/groups\/[a-zA-Z0-9_-]+$/.test(c.path)) || !compatibleGroups(design))
    return whole(interactionConflict)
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
