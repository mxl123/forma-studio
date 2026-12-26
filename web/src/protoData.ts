export type Device = 'app' | 'h5' | 'web'
export type Kind = 'text' | 'button' | 'rect' | 'icon' | 'image' | 'input' | 'hotspot'
export type ChoiceGroup = {
  id: string
  name: string
  min: number
  max: number
  activeBg?: string
  activeColor?: string
  requireChange?: boolean
}
export type Behavior = {
  group: string
  kind: 'option' | 'count' | 'hint' | 'submit' | 'discard' | 'reset' | 'values' | 'saved' | 'clear'
  value?: string
  initial?: boolean
}
export type Visibility = {
  group: string
  condition: 'selected' | 'unselected' | 'valid' | 'invalid' | 'changed' | 'unchanged' | 'empty' | 'filled'
  value?: string
}
export type Scalar = string | number | boolean
export type Variable = { id: string; name: string; initial: Scalar }
export type Rule = { from: string; event: string; to: string; guard?: string; set?: Record<string, string> }
export type Machine = { id: string; name: string; initial: string; states: string[]; rules: Rule[] }
export type Motion = { kind: 'fade' | 'left' | 'right' | 'up' | 'down' | 'scale'; duration: number }
export type AnimationFrame = {
  at: number
  x: number
  y: number
  scale: number
  rotate: number
  opacity: number
}
export type LayerAnimation = {
  trigger: 'enter' | 'tap'
  duration: number
  delay: number
  iterations: number
  easing: 'linear' | 'ease-in' | 'ease-out' | 'ease-in-out'
  frames: AnimationFrame[]
}
export type RequestAction = {
  api: string
  params?: Record<string, string>
  map?: Record<string, string>
  success?: string
  failure?: string
  error?: string
}
export type Effect = {
  bind?: string
  show?: string
  enable?: string
  text?: string
  set?: Record<string, string>
  machine?: string
  event?: string
  request?: RequestAction
  transition?: Motion
}
export type Connector = {
  id: string
  name: string
  method: 'GET' | 'POST'
  params: string[]
  description?: string
}
export interface Layer {
  id: string
  name?: string
  hidden?: boolean
  locked?: boolean
  groupId?: string
  type: Kind
  x: number
  y: number
  w: number
  h: number
  text?: string
  color?: string
  bg?: string
  size?: number
  weight?: number
  radius?: number
  align?: 'left' | 'center' | 'right'
  src?: string
  icon?: string
  link?: string
  behavior?: Behavior
  visibleWhen?: Visibility
  effect?: Effect
  animation?: LayerAnimation
  shade?: boolean
}
export interface Page {
  id: string
  name: string
  device: Device
  width: number
  height: number
  elements: Layer[]
}
export type DesignGuide =
  | { kind: 'ui'; sourceVersion?: number }
  | { kind: 'figma'; fileKey: string; nodeId?: string; versionId?: string }
export interface Design {
  guide?: DesignGuide
  pages: Page[]
  groups?: ChoiceGroup[]
  variables?: Variable[]
  machines?: Machine[]
}

export const kinds: Record<Kind, string> = {
  text: '文本',
  rect: '矩形',
  image: '图片',
  icon: '图标',
  button: '按钮',
  input: '输入框',
  hotspot: '热区',
}
export const devices: Record<Device, [string, number, number]> = {
  app: ['App', 390, 844],
  h5: ['H5', 390, 760],
  web: ['Web', 1280, 820],
}
export const images = { alps: '布莱埃斯湖', dock: '湖畔木舟', coast: '阿马尔菲海岸', kyoto: '京都' }
export const imageURL = (key: string) => '/images/' + key + '.webp'
const ink = '#15171c',
  muted = '#6e7581',
  white = '#ffffff',
  blue = '#007aff',
  light = '#f3f5f8'
export const defaults: Record<Kind, Partial<Layer>> = {
  text: { color: ink, size: 18, weight: 400 },
  rect: { bg: '#e5eaf2' },
  image: {},
  icon: { icon: 'Heart', color: ink, size: 24 },
  button: { bg: blue, color: white, size: 17, weight: 600, align: 'center', radius: 14 },
  input: { bg: light, color: muted, size: 16, weight: 400, radius: 14 },
  hotspot: {},
}
export const uid = () =>
  'u' +
  Array.from(crypto.getRandomValues(new Uint8Array(16)), (n) => n.toString(16).padStart(2, '0')).join('')
export const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, Math.round(v)))
export function bound(l: Layer, page: Page): Layer {
  const w = clamp(l.w, 1, page.width)
  const h = clamp(l.h, 1, page.height)
  return { ...l, w, h, x: clamp(l.x, 0, page.width - w), y: clamp(l.y, 0, page.height - h) }
}
export function insert(type: Kind, page: Page): Layer {
  const props: Record<Kind, Partial<Layer>> = {
    text: { text: '新建文本' },
    button: { text: '继续', bg: '#0065d5' },
    rect: { radius: 12, h: 108 },
    image: { src: imageURL('alps'), w: 220, h: 150, radius: 14 },
    icon: { w: 48 },
    input: { text: '请输入内容', w: 240, color: '#525d71' },
    hotspot: { text: '跳转区域', w: 140, h: 72 },
  }
  const model = { id: uid(), type, x: 0, y: 0, w: 160, h: 48, ...props[type] }
  return bound({ ...model, x: (page.width - model.w) / 2, y: (page.height - model.h) / 2 }, page)
}
export function makePage(device: Device, id: string = uid(), name = '新页面'): Page {
  const [, width, height] = devices[device]
  return { id, name, device, width, height, elements: [] }
}

function text(
  id: string,
  value: string,
  x: number,
  y: number,
  w: number,
  h: number,
  size = 16,
  weight = 400,
  color = ink,
  align: Layer['align'] = 'left',
): Layer {
  return { id, type: 'text', text: value, x, y, w, h, size, weight, color, align }
}
function rect(id: string, x: number, y: number, w: number, h: number, bg = light, radius = 0): Layer {
  return { id, type: 'rect', x, y, w, h, bg, radius }
}
function image(
  id: keyof typeof images,
  x: number,
  y: number,
  w: number,
  h: number,
  radius = 0,
  shade = false,
): Layer {
  return { id, type: 'image', src: imageURL(id), text: images[id], x, y, w, h, radius, shade }
}
function icon(
  id: string,
  value: string,
  x: number,
  y: number,
  w: number,
  size: number,
  color = ink,
  bg = '#ffffff00',
  link?: string,
): Layer {
  return { id, type: 'icon', icon: value, x, y, w, h: w, size, color, bg, radius: Math.floor(w / 2), link }
}
function button(id: string, value: string, x: number, y: number, w: number, h: number, link: string): Layer {
  return { id, type: 'button', text: value, x, y, w, h, link, radius: Math.floor(h / 2) }
}
function hotspot(id: string, value: string, x: number, y: number, w: number, h: number, link: string): Layer {
  return { id, type: 'hotspot', text: value, x, y, w, h, link }
}
function nav(current: string): Layer[] {
  return [
    rect('border', 0, 753, 390, 1, '#e9eaec'),
    ...[
      ['explore', 'Compass', '探索'],
      ['detail', 'Map', '目的地'],
      ['favorites', 'Heart', '收藏'],
    ].flatMap(([id, glyph, label], i) => {
      const x = 130 * i,
        color = current === id ? blue : '#858c96'
      return [
        icon('nav' + i, glyph, x + 48, 759, 34, 25, color),
        text('tab' + i, label, x, 791, 130, 18, 12, 600, color, 'center'),
        hotspot('goto' + i, label, x, 754, 130, 58, id),
      ]
    }),
  ]
}
function app(): Design {
  const explore = makePage('app', 'explore', '探索首页')
  explore.elements = [
    text('title', '探索', 22, 53, 216, 55, 36, 750),
    icon('heart', 'Heart', 327, 60, 42, 23, ink, light, 'favorites'),
    rect('search-bar', 21, 122, 348, 45, light, 15),
    icon('search-icon', 'Search', 32, 132, 25, 20, muted),
    { id: 'search', type: 'input', text: '搜索城市或目的地', x: 52, y: 122, w: 317, h: 45, radius: 15 },
    image('dock', 21, 186, 348, 270, 24, true),
    {
      ...button('recommend', '本周精选', 38, 203, 84, 32, 'detail'),
      color: white,
      bg: '#20273388',
      size: 14,
    },
    text('lake', '布莱埃斯湖', 42, 363, 256, 46, 30, 700, white),
    icon('pin', 'MapPin', 40, 408, 21, 17, white),
    text('location', '意大利，南蒂罗尔', 65, 406, 225, 25, 15, 500, white),
    icon('arrow', 'ArrowUpRight', 307, 390, 42, 23, ink, white),
    hotspot('details', '查看布莱埃斯湖', 21, 186, 348, 270, 'detail'),
    text('popular', '热门目的地', 21, 478, 228, 38, 23, 700),
    { ...text('more', '查看全部', 276, 483, 75, 30, 15, 500, blue, 'right'), link: 'favorites' },
    icon('chevron', 'ChevronRight', 350, 488, 20, 18, blue, undefined, 'favorites'),
    image('coast', 21, 532, 167, 142, 19),
    image('kyoto', 202, 532, 167, 142, 19),
    text('coast-name', '阿马尔菲海岸', 22, 682, 168, 27, 18, 650),
    text('kyoto-name', '京都', 203, 682, 167, 27, 18, 650),
    text('coast-info', '意大利', 22, 709, 160, 21, 14, 400, muted),
    text('kyoto-info', '日本', 203, 709, 160, 21, 14, 400, muted),
    ...nav('explore'),
  ]
  const detail = makePage('app', 'detail', '目的地详情')
  detail.elements = [
    image('alps', 0, 0, 390, 406),
    icon('back', 'ChevronLeft', 21, 56, 43, 25, ink, '#fffffff2', 'explore'),
    icon('save', 'Heart', 326, 56, 43, 22, ink, '#fffffff2', 'favorites'),
    rect('sheet', 0, 373, 390, 453, white, 32),
    text('title', '布莱埃斯湖', 23, 398, 302, 49, 31, 720),
    icon('star', 'Star', 304, 410, 24, 21, '#ee9d0b'),
    text('rating', '4.9', 332, 406, 44, 32, 18, 650),
    icon('pin', 'MapPin', 21, 451, 21, 18, muted),
    text('region', '意大利，南蒂罗尔', 46, 448, 311, 26, 16, 450, muted),
    rect('stats', 22, 493, 346, 88, light, 18),
    ...[
      ['最佳季节', '6–9 月'],
      ['建议时长', '1 天'],
      ['游玩方式', '环湖徒步'],
    ].flatMap(([label, value], i) => [
      text('label' + i, label, 23 + 114 * i, 507, 114, 25, 14, 450, muted, 'center'),
      text('stat' + i, value, 23 + 114 * i, 535, 114, 29, 17, 650, ink, 'center'),
    ]),
    rect('rule1', 136, 519, 1, 36, '#dfe2e8'),
    rect('rule2', 252, 519, 1, 36, '#dfe2e8'),
    text('intro', '关于这里', 23, 602, 325, 34, 22, 700),
    text(
      'body',
      '藏在多洛米蒂群山之间的高山湖泊。清晨沿湖岸漫步，或划一艘木船，近距离看湖水从湛蓝渐变到翡翠绿。',
      23,
      643,
      344,
      83,
      17,
      400,
      '#555b65',
    ),
    button('collect', '加入我的收藏', 22, 752, 346, 56, 'favorites'),
  ]
  const favorites = makePage('app', 'favorites', '我的收藏')
  favorites.elements = [
    text('title', '我的收藏', 21, 53, 267, 55, 35, 730),
    text('count', '3 个目的地', 22, 108, 230, 28, 17, 400, muted),
    ...(['alps', 'coast', 'kyoto'] as const).flatMap((key, i) => {
      const top = 166 + 188 * i
      return [
        image(key, 21, top, 348, 170, 21, true),
        text('title' + i, images[key], 40, top + 94, 270, 36, 24, 700, white),
        text('country' + i, ['意大利', '意大利', '日本'][i], 41, top + 129, 275, 24, 15, 500, white),
        icon('heart' + i, 'Heart', 310, top + 16, 39, 21, '#ef435e', white),
      ]
    }),
    hotspot('detail', '查看详情', 21, 166, 348, 170, 'detail'),
    ...nav('favorites'),
  ]
  return { pages: [explore, detail, favorites] }
}
function h5(): Design {
  const intro = makePage('h5', 'explore', '活动首页')
  intro.elements = [
    image('coast', 0, 0, 390, 473, 0, true),
    text('name', '漫游旅行', 26, 25, 225, 37, 22, 690, white),
    text('title', '遇见阿马尔菲', 25, 344, 340, 58, 37, 700, white),
    text('tag', '蔚蓝海岸的夏日旅行', 26, 404, 320, 33, 18, 500, white),
    text('intro', '海岸线上的 3 天 2 夜', 24, 498, 342, 47, 24, 700),
    text(
      'body',
      '在海边小镇漫步，沿着石阶走向港口，搭一班渡轮望向彩色山城。',
      25,
      551,
      340,
      66,
      18,
      400,
      muted,
    ),
    button('next', '查看路线', 24, 669, 342, 57, 'detail'),
  ]
  const route = makePage('h5', 'detail', '旅行路线')
  route.elements = [
    icon('back', 'ChevronLeft', 17, 16, 43, 26, ink, light, 'explore'),
    text('title', '旅行路线', 79, 15, 232, 46, 22, 670, ink, 'center'),
    image('coast', 22, 84, 346, 235, 23),
    ...['波西塔诺', '阿马尔菲', '拉韦洛'].flatMap((v, i) => [
      text('day' + i, '第 ' + (i + 1) + ' 天', 23, 351 + i * 89, 87, 38, 16, 600, blue),
      text('town' + i, v, 123, 350 + i * 89, 235, 38, 22, 650),
      rect('rule' + i, 23, 414 + i * 89, 342, 1),
    ]),
    button('return', '返回首页', 24, 669, 342, 57, 'explore'),
  ]
  return { pages: [intro, route] }
}
function web(): Design {
  const home = makePage('web', 'explore', '旅行首页')
  home.elements = [
    text('brand', '漫游旅行', 65, 23, 254, 54, 32, 700),
    { ...text('nav', '探索目的地', 929, 27, 170, 45, 20, 600, blue, 'right'), link: 'detail' },
    icon('user', 'CircleUser', 1160, 22, 54, 33, ink, light),
    image('dock', 64, 105, 1152, 506, 32, true),
    text('heading', '走进多洛米蒂', 115, 383, 869, 85, 61, 720, white),
    text('subtitle', '发现阿尔卑斯山脉的翡翠湖', 118, 475, 794, 52, 26, 500, white),
    { ...button('next', '探索目的地', 945, 446, 213, 65, 'detail'), size: 22, color: ink, bg: white },
    image('coast', 64, 614, 234, 152, 24),
    image('kyoto', 660, 614, 234, 152, 24),
    text('italy', '阿马尔菲海岸', 329, 648, 295, 45, 29, 680),
    text('italy-label', '意大利', 330, 705, 270, 32, 21, 400, muted),
    text('japan', '京都', 922, 648, 264, 45, 29, 680),
    text('japan-label', '日本', 923, 705, 220, 32, 21, 400, muted),
  ]
  const detail = makePage('web', 'detail', '目的地详情')
  detail.elements = [
    image('alps', 58, 56, 576, 708, 31),
    icon('back', 'ArrowLeft', 707, 68, 56, 30, ink, light, 'explore'),
    text('title', '布莱埃斯湖', 711, 213, 511, 92, 60, 720),
    text('country', '意大利，南蒂罗尔', 713, 316, 480, 43, 25, 460, muted),
    text(
      'body',
      '藏在多洛米蒂群山之间的高山湖泊。清晨沿湖岸漫步，或划一艘木船，近距离看湖水从湛蓝渐变到翡翠绿。',
      713,
      388,
      455,
      170,
      25,
      400,
    ),
    { ...button('home', '探索更多目的地', 714, 628, 339, 67, 'explore'), size: 22 },
  ]
  return { pages: [home, detail] }
}
export function makePrototype(kind: Device): Design {
  return { app, h5, web }[kind]()
}
