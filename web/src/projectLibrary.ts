import type { Project } from './core'
export const filters = {
  all: '全部',
  owned: '我负责的',
  joined: '我参与的',
  review: '评审中',
  archived: '已归档',
}
export type Filter = keyof typeof filters

export function libraryItems(projects: Project[], tab: Filter, query: string) {
  const term = query.trim().toLocaleLowerCase()
  return projects.filter((p) => {
    if (!!p.archived !== (tab === 'archived')) return false
    if (
      (tab === 'owned' && p.role !== 'owner') ||
      (tab === 'joined' && p.role === 'owner') ||
      (tab === 'review' && p.status !== 'review')
    )
      return false
    return p.title.toLocaleLowerCase().includes(term)
  })
}
