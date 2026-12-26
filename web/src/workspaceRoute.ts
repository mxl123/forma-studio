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
