import type { DesignGuide } from './protoData'

type FigmaGuide = Extract<DesignGuide, { kind: 'figma' }>
const file = /^[a-zA-Z0-9]{6,64}$/
const node = /^\d{1,16}-\d{1,16}$/
const version = /^\d{1,32}$/

// Only the identifiers belong in the shared revision. Never persist a title,
// tracking string, invite token, fragment or arbitrary destination.
export function figmaGuide(input: string): FigmaGuide | undefined {
  let url: URL
  try {
    url = new URL(input.trim())
  } catch {
    return
  }
  if (
    !['https://www.figma.com', 'https://figma.com'].includes(url.origin) ||
    url.username ||
    url.password ||
    url.searchParams.getAll('node-id').length > 1 ||
    url.searchParams.getAll('version-id').length > 1
  )
    return
  const fileKey = /^\/(?:design|file)\/([^/]+)(?:\/[^/]*)?\/?$/.exec(url.pathname)?.[1]
  if (!fileKey || !file.test(fileKey)) return
  const nodeId = url.searchParams.get('node-id')?.replace(':', '-')
  const versionId = url.searchParams.get('version-id')
  if ((nodeId !== undefined && !node.test(nodeId)) || (versionId !== null && !version.test(versionId))) return
  return { kind: 'figma', fileKey, ...(nodeId && { nodeId }), ...(versionId && { versionId }) }
}

export function figmaURL({ fileKey, nodeId, versionId }: FigmaGuide) {
  if (
    !file.test(fileKey) ||
    (nodeId !== undefined && !node.test(nodeId)) ||
    (versionId !== undefined && !version.test(versionId))
  )
    return ''
  const url = new URL('https://www.figma.com/design/' + fileKey + '/Design')
  if (nodeId) url.searchParams.set('node-id', nodeId)
  if (versionId) url.searchParams.set('version-id', versionId)
  return url.href
}

export function guideLabel(guide?: DesignGuide) {
  return guide?.kind === 'figma' ? 'Figma 稿' : guide?.kind === 'ui' ? 'UI 稿' : '交互原型'
}
export function guideSummary(guide?: DesignGuide, detail = false) {
  if (!guide) return '按原型直接开发'
  if (guide.kind === 'ui')
    return guide.sourceVersion ? 'UI 稿 · 基于原型 v' + guide.sourceVersion : '按 UI 稿开发'
  const label = guide.versionId ? 'Figma 稿 · 已指定版本' : 'Figma 稿 · 跟随文件更新'
  return detail ? label + '\n' + figmaURL(guide) : label
}

export function guideChange(before?: DesignGuide, after?: DesignGuide) {
  if (before?.kind === 'figma' && after?.kind === 'figma') {
    const changes = []
    if (before.fileKey !== after.fileKey) changes.push('更换 Figma 文件')
    if (before.nodeId !== after.nodeId)
      changes.push(
        '画框从「' + (before.nodeId ?? '整个文件') + '」改为「' + (after.nodeId ?? '整个文件') + '」',
      )
    if (before.versionId !== after.versionId)
      changes.push(
        'Figma 版本从「' +
          (before.versionId ?? '跟随更新') +
          '」改为「' +
          (after.versionId ?? '跟随更新') +
          '」',
      )
    return changes.join('，')
  }
  const from = guideSummary(before),
    to = guideSummary(after)
  return from === to ? '' : '交付依据从「' + from + '」变更为「' + to + '」'
}
