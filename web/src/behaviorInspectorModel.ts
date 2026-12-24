import type { Behavior, ChoiceGroup, Design, Layer, Visibility } from './protoData'

export type Bindings = ReadonlyMap<string, Behavior | undefined>

export function bind(layer: Layer, behavior?: Behavior): Layer {
  if (behavior) return { ...layer, behavior }
  const { behavior: _, ...rest } = layer
  return rest
}

export const needsOption = (condition: Visibility['condition']) =>
  condition === 'selected' || condition === 'unselected'

export function setVisibility(
  layer: Layer,
  group?: string,
  condition?: Visibility['condition'],
  value?: string,
): Layer {
  const { visibleWhen: _, ...rest } = layer
  if (!group || !condition) return rest
  if (!needsOption(condition)) return { ...rest, visibleWhen: { group, condition } }
  if (!value) return layer
  return { ...rest, visibleWhen: { group, condition, value } }
}

export function missingCondition(design: Design, group: string, options: ReadonlyMap<string, unknown>) {
  for (const page of design.pages) {
    const layer = page.elements.find(
      ({ visibleWhen: rule }) => rule?.group === group && rule.value && !options.has(rule.value),
    )
    if (layer) return { page, layer }
  }
}

export const referencesGroup = (layer: Layer, group: string) =>
  layer.behavior?.group === group || layer.visibleWhen?.group === group

// One undo step for the rule and every checked layer. Layer IDs are local to a page.
export function editGroup(design: Design, pageId: string, group: ChoiceGroup, changes: Bindings): Design {
  const groups = design.groups ?? []
  return {
    ...design,
    groups: groups.some((g) => g.id === group.id)
      ? groups.map((g) => (g.id === group.id ? group : g))
      : [...groups, group],
    pages: design.pages.map((page) =>
      page.id !== pageId || !changes.size
        ? page
        : {
            ...page,
            elements: page.elements.map((l) => (changes.has(l.id) ? bind(l, changes.get(l.id)) : l)),
          },
    ),
  }
}

// Removing a group also unbinds references on other pages, without breaking their links.
export function removeGroup(design: Design, id: string): Design {
  const { groups = [], ...rest } = design
  const remaining = groups.filter((g) => g.id !== id)
  return {
    ...rest,
    ...(remaining.length ? { groups: remaining } : {}),
    pages: design.pages.map((page) =>
      page.elements.some((l) => referencesGroup(l, id))
        ? {
            ...page,
            elements: page.elements.map((l) => {
              const result = l.behavior?.group === id ? bind(l) : l
              return result.visibleWhen?.group === id ? setVisibility(result) : result
            }),
          }
        : page,
    ),
  }
}

export function validateRule(group: ChoiceGroup, initial: number) {
  if (!group.name.trim() || Array.from(group.name.trim()).length > 60) return '请输入 1 至 60 字的组名'
  if (!Number.isInteger(group.max) || group.max < 1 || group.max > 100)
    return '最多可选数量应为 1 至 100 的整数'
  if (!Number.isInteger(group.min) || group.min < 0 || group.min > group.max)
    return '最少可选数量应为 0 至 ' + group.max + ' 的整数'
  if (initial > group.max) return '共有 ' + initial + ' 个默认选项，最多可设 ' + group.max + ' 个'
}

// Allow simultaneous renames, moves and unrelated bindings while a dialog is open.
export function staleBindings(before: Layer[], now: Layer[], changes: Bindings) {
  if (before === now || !changes.size) return false
  const values = (b?: Behavior) => JSON.stringify(b, ['group', 'kind', 'value', 'initial'])
  const origins = new Map(before.map((l) => [l.id, l]))
  const targets = new Map(now.map((l) => [l.id, l]))
  for (const id of changes.keys()) {
    const a = origins.get(id)
    const b = targets.get(id)
    if (!a || !b || values(a.behavior) !== values(b.behavior)) return true
  }
  return false
}
