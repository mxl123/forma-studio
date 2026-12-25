import type { Detail } from './core'

export const fields = ['title', 'document', 'design'] as const
type Field = (typeof fields)[number]
type Choice = Partial<Record<Field, 'local' | 'remote'>>

export function exportData(d: Detail, dirty: boolean) {
  const { version, title, kind, design, document, status } = d
  const revision = dirty ? { baseVersion: version, status: 'draft' } : { version, status }
  return { format: 'forma/1', title, kind, ...revision, document, design }
}

// Merge independent fields without writing a new revision. When both parties
// changed the same field, a human must choose which complete value to retain.
export function mergeDraft(base: Detail, local: Detail, remote: Detail, choice: Choice = {}) {
  if (base.id !== local.id || base.id !== remote.id) throw Error('项目不一致')
  const conflicts: Field[] = []
  const value = <K extends Field>(key: K): Detail[K] => {
    if (base[key] === local[key] || local[key] === remote[key]) return remote[key]
    const a = JSON.stringify(base[key])
    const b = JSON.stringify(local[key])
    const c = JSON.stringify(remote[key])
    if (a === b || b === c) return remote[key]
    if (a === c) return local[key]
    if (!choice[key]) conflicts.push(key)
    return choice[key] === 'local' ? local[key] : remote[key]
  }
  const result = { ...remote, title: value('title'), document: value('document'), design: value('design') }
  return { conflicts, result }
}
