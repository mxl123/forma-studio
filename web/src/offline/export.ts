import player from 'virtual:forma-player'
import { ApiError, download, type Detail } from '../core'
import { imageData } from '../assets'
import { packShow, showHTML } from './format'

export async function downloadShow(d: Detail, dirty: boolean, overlay?: string) {
  const version = dirty ? '未保存草稿' : 'v' + d.version
  try {
    const data = await packShow(d.title, version, d.design, (src) => imageData(d.id, src))
    download(
      d.title + '-' + version + '.html',
      showHTML({ ...data, overlay }, player),
      'text/html;charset=utf-8',
    )
  } catch (e) {
    if (e instanceof ApiError) throw e
    throw new ApiError('未能生成离线演示，请检查画板图片后再试。', 400)
  }
}
