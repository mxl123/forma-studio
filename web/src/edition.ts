import type { ComponentType, ReactNode } from 'react'
import type { AppConfig, Detail, Project, Tab, Thread, User } from './core'
import type { Layer, Page } from './protoData'
import type { AuthProps } from './Account'
import type { ProjectHomeProps } from './ProjectHome'

export type EditionRouteContext = {
  hash: string
  me: User | null
  projects: Project[]
  config: AppConfig | null
  navigate: (nextHash: string) => void
  visit: (id?: string, tab?: Tab) => void
  openAuth: () => void
  openSignup?: () => void
  logout: () => void
}

export type EditionRoute = {
  match: (hash: string) => boolean
  title?: string
  // Static route groups can opt out of the project library and its background refresh.
  needsProjects?: boolean
  // Routes sharing a group keep the shell mounted when moving between them.
  group?: string
  render: (ctx: EditionRouteContext) => ReactNode
}

export type AuthSlotProps = {
  mode: 'login' | 'signup'
  reauth?: User
  config: AppConfig | null
  done: (user: User) => void
}

export type HomeSlotProps = {
  me: User | null
  projects: Project[]
  config: AppConfig | null
  navigate: (nextHash: string) => void
  visit: (id?: string, tab?: Tab) => void
}

// Render menuitem buttons. The account menu handles keyboard focus and dismissal.
export type AccountMenuSlotProps = Pick<HomeSlotProps, 'config' | 'navigate'>
export type WorkspaceAccountMenuSlotProps = AccountMenuSlotProps

export type WorkspaceTopBarSlotProps = {
  // Optional target for menu buttons only. Keep dialogs and overlays mounted outside it.
  toolsMenu?: HTMLDivElement | null
  // Exact versioned snapshot. The editable detail may contain newer shared drafts.
  savedDetail?: Detail
  detail: Detail
  me: User | null
  shared: boolean
  demo: boolean
  config: AppConfig | null
  navigate: (nextHash: string) => void
}

// Tools operate on the active page. The workspace retains ownership of
// permissions, selection, identifiers, undo, size limits and synchronization.
export type DesignSession = {
  projectId?: string
  version: number
  dirty: boolean
  config: AppConfig | null
  connect: () => void
  saveVersion?: () => void
}
export type DesignToolsProps = DesignSession & {
  page: Page
  selected: Layer[]
  reveal: (layer: Layer) => void
  insert: (layers: Layer[], at: { x: number; y: number }) => boolean
  update: (layers: Layer[]) => boolean
}

export type AccessSlotProps = {
  detail: Detail
  mcp: boolean
  owner: boolean
  refresh: () => void
}

export type PrimarySample = {
  detail: Detail
  threads: () => Thread[]
  summary: string
  // Each card opens the first discussion started by the named reviewer.
  reviews?: { role: string; name: string; topic: string }[]
}

export type EditionConfig = {
  name: string
  loadWorkspaceGuide?: () => Promise<import('./WorkspaceManual').GuideExtension>
  // The first example always uses the reserved #sample route.
  primarySample?: PrimarySample
  // An optional presentation overlay is an inline raster, never markup or executable code.
  prepareOfflineExport?: (projectId: string) => Promise<{ overlay?: string }>
  routes: EditionRoute[]
  slots: {
    authMethods?: ComponentType<AuthSlotProps>
    homeTopBarExtra?: ComponentType<HomeSlotProps>
    homeHeaderExtra?: ComponentType<HomeSlotProps>
    homeAccountMenuExtra?: ComponentType<AccountMenuSlotProps>
    workspaceAccountMenuExtra?: ComponentType<WorkspaceAccountMenuSlotProps>
    workspaceTopBarExtra?: ComponentType<WorkspaceTopBarSlotProps>
    designTools?: ComponentType<DesignToolsProps>
    accessMemberExtra?: ComponentType<AccessSlotProps>
    accessShareExtra?: ComponentType<AccessSlotProps>
  }
  overrides: {
    ProjectHome?: ComponentType<ProjectHomeProps>
    Auth?: ComponentType<AuthProps>
  }
}

export const edition: EditionConfig = {
  name: 'Forma',
  primarySample: undefined,
  routes: [],
  slots: { homeAccountMenuExtra: undefined, workspaceAccountMenuExtra: undefined },
  overrides: {},
}
