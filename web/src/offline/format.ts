import type { Design, Layer } from '../protoData'

export type OfflineShow = {
  title: string
  version: string
  design: Design
  images: Record<string, string>
  overlay?: string
}

export const rasterImage = /^data:image\/(?:jpeg|png|webp);base64,[a-zA-Z0-9+/]+=*$/

export async function packShow(
  title: string,
  version: string,
  design: Design,
  load: (src: string) => Promise<string>,
): Promise<OfflineShow> {
  // Never embed the workspace object, document, project history or API mappings.
  const images: Record<string, string> = {}
  const keys = new Map<string, string>()
  const pages = []
  for (const page of design.pages) {
    const elements: Layer[] = []
    for (const layer of page.elements) {
      if (layer.hidden) continue
      const { src, ...rest } = layer
      const item: Layer = { ...rest }
      if (layer.effect?.request) item.effect = { ...layer.effect, request: { api: 'offline' } }
      if (item.type === 'image' && src) {
        let key = keys.get(src)
        if (!key) {
          const data = rasterImage.test(src) ? src : await load(src)
          if (!rasterImage.test(data)) throw new Error('图片格式不受支持')
          key = 'image' + keys.size
          keys.set(src, key)
          images[key] = data
        }
        item.src = key
      }
      elements.push(item)
    }
    const { id, name, device, width, height } = page
    pages.push({ id, name, device, width, height, elements })
  }
  const { groups, variables, machines } = design
  return { title, version, design: { pages, groups, variables, machines }, images }
}

export function unpackShow(data: OfflineShow) {
  for (const page of data.design.pages) {
    for (const layer of page.elements) {
      if (!layer.src) continue
      const src = data.images[layer.src]
      if (!rasterImage.test(src)) throw Error('演示图片已损坏')
      layer.src = src
    }
  }
  return data
}

export function showHTML(data: OfflineShow, player: { js: string; css: string; hash: string }) {
  // The only executable content is the pinned player. User strings stay
  // inside a non-executable JSON element, even if they contain HTML end tags.
  const json = JSON.stringify(data).replaceAll('<', '\\u003c')
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'sha256-${player.hash}'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'">
<meta name="referrer" content="no-referrer">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>交互演示</title>
<style>${player.css}</style>
</head>
<body>
<main id="show"><noscript>请使用支持 JavaScript 的浏览器打开此交互演示。</noscript></main>
<script id="model" type="application/json">${json}</script>
<script>${player.js}</script>
</body></html>`
}
