import type { Logic } from './logic'
import type { Machine } from './protoData'

export type StatePreview = ReadonlyMap<string, string>

// Drop obsolete choices after an undo or a collaborator renames a state.
export function validPreview(machines: Machine[] | undefined, choices: StatePreview): StatePreview {
  if (!choices.size) return choices
  const valid = new Map<string, string>()
  for (const m of machines ?? []) {
    const state = choices.get(m.id)
    if (state && state !== m.initial && m.states.includes(state)) valid.set(m.id, state)
  }
  return valid.size === choices.size ? choices : valid
}

// Only the design surface reads this snapshot. Neither transition guards,
// assignments nor connector callbacks are executed when the author previews a state.
export function previewStates(logic: Logic, choices: StatePreview): Logic {
  if (!choices.size) return logic
  const states = new Map(logic.states)
  const context = new Map(logic.context)
  for (const [id, value] of choices) {
    if (!logic.machines.get(id)?.states.includes(value)) continue
    states.set(id, value)
    context.set(id, value)
  }
  return { ...logic, states, context }
}
