import { api, ApiError, download, type Detail } from './core.ts'
import { uuid } from './uuid.ts'
import { workspaceRoute } from './workspaceRoute.ts'

const temporary = new Map<string, string>()
const pathPattern = /^\/api\/projects\/([\w-]{1,64})\/assets\/([\w-]{1,64})$/
const markdownPattern = /!\[[^\]\n]*\]\((\/api\/projects\/[\w-]{1,64}\/assets\/[\w-]{1,64})\)/g

export function assetURL(src?: string) {
  if (!src) return
  if (
    /^\/images\/[\w-]+\.webp$/.test(src) ||
    /^data:image\/(png|webp|jpeg);base64,[a-zA-Z0-9+/]+=*$/.test(src)
  )
    return src
  const m = pathPattern.exec(src)
  if (!m) return
  const workspace = workspaceRoute(location.hash)
  if (workspace?.route === 'share') return '/api/shared/' + workspace.code + '/assets/' + m[2]
  if (m[1] === 'sample' || m[1] === 'sample-travel') return temporary.get(src)
  if (workspace?.route !== 'project' || workspace.code !== m[1]) return
  return src
}

function asData(b: Blob) {
  return new Promise<string>((ok, fail) => {
    const reader = new FileReader()
    reader.onload = () => ok(String(reader.result))
    reader.onerror = () => fail(new ApiError('图片读取失败', 400))
    reader.readAsDataURL(b)
  })
}

// Keep small source files intact. Resize large screenshots locally so the
// request stays under the binary and pixel limits enforced by the server.
async function prepareImage(file: File) {
  if (!/^image\/(png|webp|jpeg)$/.test(file.type) || file.size > 12 * 1024 * 1024)
    throw new ApiError('请选择不超过 12 MiB 的 PNG、JPEG 或 WebP 图片', 400)
  const bitmap = await createImageBitmap(file).catch(() => {
    throw new ApiError('浏览器无法识别这张图片', 400)
  })
  try {
    const pixels = bitmap.width * bitmap.height
    if (
      file.size <= 2097152 &&
      pixels <= 8000000 &&
      Math.max(bitmap.width, bitmap.height) <= 8192 &&
      file.type !== 'image/jpeg'
    )
      return asData(file)
    const scale = Math.min(1, Math.sqrt(7900000 / pixels), 4096 / Math.max(bitmap.width, bitmap.height))
    const el = document.createElement('canvas')
    const ctx = el.getContext('2d')
    if (!ctx) throw new ApiError('无法调整图片，请缩小尺寸后再试', 400)
    for (const factor of [1, 0.8, 0.6, 0.4, 0.25]) {
      el.width = Math.max(1, Math.round(bitmap.width * scale * factor))
      el.height = Math.max(1, Math.round(bitmap.height * scale * factor))
      ctx.drawImage(bitmap, 0, 0, el.width, el.height)
      const data = el.toDataURL(file.type === 'image/jpeg' ? 'image/jpeg' : 'image/webp', 0.92)
      if (data.startsWith('data:image/') && data.length < 2500000) return data
    }
    throw new ApiError('压缩后图片仍过大，请换一张较小的图片', 400)
  } finally {
    bitmap.close()
  }
}
export async function uploadImage(d: Detail, file: File) {
  const data = await prepareImage(file)
  let src = ''
  if (d.id === 'sample' || d.id === 'sample-travel') {
    src = '/api/projects/' + d.id + '/assets/' + uuid()
    temporary.set(src, data)
  } else {
    src = (await api<{ src: string }>('/projects/' + d.id + '/assets', { data })).src
  }
  const name = file.name
    .replace(/\.[a-z0-9]+$/i, '')
    .replace(/[\[\]\r\n\\`*<>]/g, '')
    .slice(0, 80)
  return '![' + (name || '图片') + '](' + src + ')'
}

export async function imageData(projectId: string, src: string) {
  const url = assetURL(src)
  if (!url || (!src.startsWith('/images/') && pathPattern.exec(src)?.[1] !== projectId))
    throw new ApiError('文档含其他项目的图片，请重新上传', 400)
  const local = temporary.get(src)
  if (local) return local
  const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(20000) })
  if (!response.ok || !/^image\/(jpeg|png|webp)$/.test(response.headers.get('Content-Type') || ''))
    throw new ApiError('图片已失效或无权读取，请重新打开项目', 403)
  return asData(await response.blob())
}

export async function collectFiles(d: Detail, onlyMarkdown = false) {
  const sources = new Set(Array.from(d.document.matchAll(markdownPattern), (m) => m[1]))
  if (!onlyMarkdown)
    for (const p of d.design.pages)
      for (const l of p.elements) if (l.src && pathPattern.test(l.src)) sources.add(l.src)
  if (sources.size > 128) throw new ApiError('单个版本最多引用 128 张图片', 400)
  const files: Record<string, string> = {}
  for (const src of sources) files[src] = await imageData(d.id, src)
  return files
}

export async function downloadMarkdown(d: Detail) {
  const files = await collectFiles(d, true)
  download(
    d.title + '.md',
    d.document.replace(markdownPattern, (full, url) =>
      full.replace('](' + url + ')', '](' + files[url] + ')'),
    ),
    'text/markdown',
  )
}
