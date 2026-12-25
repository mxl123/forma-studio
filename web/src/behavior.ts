import type { ChoiceGroup, Design, Layer } from './protoData'

type Label = { order: number; text?: string }
type Selection = { values: ReadonlySet<string>; text: string }
type GroupState = {
  group: ChoiceGroup
  labels: ReadonlyMap<string, Label>
  initial: Selection
  current: Selection
  saved: Selection
  changed: boolean
}

// One playback belongs to one preview session. Sharing the design never
// shares the viewer's selections. Snapshots are reused until the next edit.
export type Playback = ReadonlyMap<string, GroupState>
type Presentation = { layer: Layer; pressed?: boolean; disabled?: boolean; interactive: boolean }
type Activation = { playback: Playback; allowed: boolean; message?: string }

function hasAction({ link, effect }: Layer) {
  return !!(link || effect?.machine || effect?.request || Object.keys(effect?.set ?? {}).length)
}

const placeholders = /{{(count|min|max|values|saved)}}/g
// Cap expanded text at the same scale as a layer, including repeated
// {{values}}. Never recursively evaluate a label as a template.
const maxText = 5000
function truncate(text: string) {
  if (text.length <= maxText) return text
  return text.slice(0, maxText - 1).replace(/[\uD800-\uDBFF]$/, '') + '…'
}

function selection(labels: ReadonlyMap<string, Label>, values: ReadonlySet<string>): Selection {
  const ordered = [...values].sort((a, b) => labels.get(a)!.order - labels.get(b)!.order)
  const text = ordered.map((id) => labels.get(id)!.text || id).join('、')
  return { values, text: truncate(text) }
}

export function createPlayback(design: Design): Playback {
  if (!design.groups?.length) return new Map()
  const index = new Map(
    design.groups?.map((group) => [
      group.id,
      { group, labels: new Map<string, Label>(), initial: new Set<string>() },
    ]),
  )
  for (const page of design.pages) {
    for (const layer of page.elements) {
      const b = layer.behavior
      if (b?.kind !== 'option') continue
      const entry = index.get(b.group)
      if (!entry) continue
      const id = b.value ?? layer.id
      const label = entry.labels.get(id) ?? { order: entry.labels.size }
      if (!label.text) label.text = layer.text?.replace(placeholders, '').trim()
      entry.labels.set(id, label)
      if (b.initial) entry.initial.add(id)
    }
  }
  const playback = new Map<string, GroupState>()
  for (const [id, entry] of index) {
    const initial = selection(entry.labels, entry.initial)
    playback.set(id, { ...entry, initial, current: initial, saved: initial, changed: false })
  }
  return playback
}

// Compare once per action, including when a user reselects the exact same
// values in a different order. All dependent layers can then read in O(1).
function hasChanges(current: Selection, saved: Selection) {
  if (current === saved) return false
  if (current.values.size !== saved.values.size) return true
  for (const id of current.values) if (!saved.values.has(id)) return true
  return false
}

function blocked({ group, current, changed }: GroupState) {
  const count = current.values.size
  if (count < group.min) return `还需选择 ${group.min - count} 个`
  if (count > group.max) return `最多选择 ${group.max} 个`
  if (group.requireChange && !changed) return '选择未更改'
}

export function visible(playback: Playback, layer: Layer): boolean {
  if (layer.hidden) return false
  const rule = layer.visibleWhen
  if (!rule) return true
  const state = playback.get(rule.group)
  if (!state) return false
  const { condition, value } = rule
  if (condition === 'selected' || condition === 'unselected') {
    if (!value) return false
    return state.current.values.has(value) === (condition === 'selected')
  }
  if (value !== undefined) return false
  switch (condition) {
    case 'valid':
      return !blocked(state)
    case 'invalid':
      return !!blocked(state)
    case 'changed':
      return state.changed
    case 'unchanged':
      return !state.changed
    case 'empty':
      return !state.current.values.size
    case 'filled':
      return !!state.current.values.size
    default:
      return false
  }
}

function caption(state: GroupState, layer: Layer) {
  const { current, saved, group } = state
  const count = current.values.size
  const source = layer.text
  if (source?.includes('{{')) {
    const tokens = { count, min: group.min, max: group.max, values: current.text, saved: saved.text }
    let text = ''
    let start = 0
    for (const match of source.matchAll(placeholders)) {
      text += source.slice(start, match.index) + tokens[match[1] as keyof typeof tokens]
      if (text.length > maxText) return truncate(text)
      start = match.index! + match[0].length
    }
    if (start) return truncate(text + source.slice(start))
  }
  switch (layer.behavior?.kind) {
    case 'count':
      return `已选 ${count} / ${group.max}`
    case 'hint':
      return blocked(state) ?? (count === group.max ? '已达上限，可提交' : '可以提交')
    case 'values':
      return current.text || source
    case 'saved':
      return saved.text || source
    default:
      return source
  }
}

export function present(playback: Playback, layer: Layer): Presentation {
  const b = layer.behavior
  if (!b) return { layer, interactive: hasAction(layer) }
  const state = playback.get(b.group)
  if (!state) return { layer, interactive: false, disabled: true }
  const text = caption(state, layer)
  const rendered = text === layer.text ? layer : { ...layer, text }
  switch (b.kind) {
    case 'option': {
      const pressed = state.current.values.has(b.value ?? layer.id)
      const bg = state.group.activeBg ?? '#194b40'
      const color = state.group.activeColor ?? '#ffffff'
      return { layer: pressed ? { ...rendered, bg, color } : rendered, pressed, interactive: true }
    }
    case 'submit':
      return { layer: rendered, disabled: !!blocked(state), interactive: true }
    case 'discard':
    case 'clear':
    case 'reset':
      return { layer: rendered, interactive: true }
    default:
      return { layer: rendered, interactive: hasAction(layer) }
  }
}

export function activate(playback: Playback, layer: Layer): Activation {
  if (!visible(playback, layer)) return { playback, allowed: false }
  const b = layer.behavior
  if (!b) return { playback, allowed: hasAction(layer) }
  const state = playback.get(b.group)
  if (!state) return { playback, allowed: false, message: '未找到选择组' }
  const { group, labels, initial } = state
  let { current, saved } = state
  switch (b.kind) {
    case 'option': {
      const id = b.value ?? layer.id
      if (!labels.has(id)) return { playback, allowed: false, message: '未找到选项' }
      const values = new Set(current.values)
      if (!values.delete(id)) {
        if (group.max === 1) values.clear()
        if (values.size >= group.max) {
          return { playback, allowed: false, message: `最多选择 ${group.max} 个，请先取消一项` }
        }
        values.add(id)
      }
      current = selection(labels, values)
      break
    }
    case 'submit': {
      const message = blocked(state)
      if (message) return { playback, allowed: false, message }
      saved = current
      break
    }
    case 'clear':
      current = selection(labels, new Set())
      break
    case 'discard':
      current = saved
      break
    case 'reset':
      current = saved = initial
      break
    default:
      return { playback, allowed: hasAction(layer) }
  }
  const next = new Map(playback)
  next.set(b.group, { ...state, current, saved, changed: hasChanges(current, saved) })
  return { playback: next, allowed: true }
}
