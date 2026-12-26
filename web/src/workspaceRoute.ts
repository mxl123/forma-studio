import type { Tab } from './core'

export type WorkspaceView = Tab | 'edit'

// A shared link retains its original scope regardless of the selected view.
export function workspaceRoute(hash: string) {
  const match = /^(#(share|project)\/([a-zA-Z0-9_-]+))(?:\/(edit|doc|delivery))?$/.exec(hash)
  if (!match) return
  const [, base, route, code, name] = match
  const view = (route === 'share' && name === 'edit' ? 'design' : name || 'design') as WorkspaceView
  return { base, route, code, view }
}

export function workspaceLink(base: string, view: WorkspaceView) {
  return view === 'design' || (base.startsWith('#share/') && view === 'edit') ? base : base + '/' + view
}

// A normal project opens on its brief. Keep existing bare project URLs,
// presentation samples, and explicit links to a particular view intact.
export function projectEntry(id?: string, target?: Tab) {
  const sample = id === 'sample' ? '#sample' : id === 'sample-travel' ? '#sample/travel' : undefined
  const view = target ?? (sample || !id ? 'design' : 'doc')
  return { view, href: sample ?? (id ? workspaceLink('#project/' + id, view) : '') }
}
