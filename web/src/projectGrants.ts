export const projectGrantLimit = 20

export type GrantProject = { id: string; title: string; role: string; note?: string }

export function toggleProject(ids: string[], id: string, required?: string) {
  if (id === required) return ids
  if (ids.includes(id)) return ids.filter((item) => item !== id)
  return ids.length < projectGrantLimit ? [...ids, id] : ids
}

export function grantScopes(projects: { role: string }[]) {
  if (!projects.length) return []
  const scopes = ['read']
  if (projects.every((p) => ['owner', 'editor', 'commenter'].includes(p.role))) scopes.push('comment')
  if (projects.every((p) => p.role === 'owner' || p.role === 'editor')) scopes.push('edit')
  return scopes
}

export function filterGrants(
  projects: GrantProject[],
  selected: string[],
  query: string,
  onlySelected: boolean,
) {
  if (onlySelected) return projects.filter((p) => selected.includes(p.id))
  const term = query.trim().toLowerCase()
  if (!term) return projects
  return projects.filter((p) => p.title.toLowerCase().includes(term) || p.id.toLowerCase().includes(term))
}
