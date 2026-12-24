import type { Design, Layer, Behavior, Page } from './protoData'

export const interestTitle = '阅读清单 · 兴趣方向交互'
export const interestDoc = `# 兴趣方向与次日推荐

绑定读者可以[修改学科](#page/edit)，提前看到[下一次生效的方向](#page/plan)。本例从当天有推荐、还没有新计划的情形开始。方向来自学科字典。

## 试一试

打开原型并点击「演示」。先取消工业技术，再选择社会科学。观察余量提示、计数和保存按钮。

- 初始方向为基础科学、医药卫生和工业技术。选择范围为 3 至 5 个，同一方向只能选一次。
- 再点选中项即可取消。选满后尝试第 6 个，必须保留原来的 5 个并提示原因。数量不够或与上次保存的集合相同，不能提交。
- 保存后显示次日计划。返回修改时回填刚才的选择。清空后点「放弃修改」，恢复上次保存的结果。反复保存只覆盖次日计划，保留今天的推荐。

## 研发和测试

用学科编码比较集合，忽略点击顺序。提交完整编码集合和字典版本，服务端复核身份、数量和可选范围。以服务端返回的上海业务日期为准，业务日切换后重新读取。保存失败应保留试选并允许重试。

演示只在当前窗口记住选择，不发起业务请求。点「从头演示」可回到初始状态。网络异常、过期字典和跨日刷新仍需在真实业务接口中验证。`

const group = 'subjects',
  green = '#194b40',
  ink = '#122e26',
  muted = '#597069',
  wash = '#eef4f1',
  lime = '#d8f5ad'
const act = (kind: Behavior['kind']) => ({ group, kind })
function text(id: string, label: string, y: number, size: number, props: Partial<Layer> = {}): Layer {
  return { id, type: 'text', x: 24, y, w: 342, h: 32, text: label, size, weight: 500, color: ink, ...props }
}
function button(id: string, label: string, y: number, props: Partial<Layer> = {}): Layer {
  return text(id, label, y, 17, {
    type: 'button',
    bg: green,
    color: '#ffffff',
    h: 56,
    radius: 18,
    weight: 620,
    align: 'center',
    ...props,
  })
}
function phone(id: string, name: string, elements: Layer[]): Page {
  return {
    id,
    name,
    device: 'app',
    width: 390,
    height: 844,
    elements: [
      {
        id: 'mark',
        type: 'icon',
        icon: 'Bookmark',
        x: 24,
        y: 64,
        w: 32,
        h: 32,
        size: 19,
        radius: 10,
        bg: lime,
        color: green,
      },
      text('brand', '阅读清单', 64, 15, { x: 65, w: 177, weight: 640 }),
      ...elements,
    ],
  }
}
const subjects = [
  ['N', '基础科学'],
  ['R', '医药卫生'],
  ['T', '工业技术'],
  ['C', '社会科学'],
  ['G', '教科文艺'],
  ['F', '经济财政'],
  ['S', '农业科学'],
  ['B', '哲学政法'],
]

export function interestDesign(): Design {
  const edit = phone('edit', '选择兴趣方向', [
    text('title', '想读哪些方向？', 122, 30, { h: 48, weight: 720 }),
    text('detail', '选择 3 至 5 个学科，明天起更新推荐。', 174, 15, { color: muted }),
    text('count', '已选 {{count}} / {{max}}', 235, 16, { w: 180, weight: 640, behavior: act('count') }),
    text('clear', '清空', 229, 15, {
      x: 294,
      w: 72,
      h: 44,
      align: 'right',
      color: green,
      behavior: act('clear'),
      visibleWhen: { group, condition: 'filled' },
    }),
    ...subjects.map(([id, name], i) =>
      button(id, name, 288 + Math.floor(i / 2) * 74, {
        w: 164,
        h: 58,
        x: i % 2 ? 202 : 24,
        radius: 17,
        bg: wash,
        color: ink,
        size: 16,
        behavior: { ...act('option'), initial: i < 3 },
      }),
    ),
    text('hint', '', 574, 15, { align: 'center', color: muted, behavior: act('hint') }),
    text('today', '今天仍按基础科学、医药卫生、工业技术推荐', 643, 14, { color: muted, align: 'center' }),
    button('submit', '保存选择', 694, { behavior: act('submit'), link: 'plan' }),
    text('discard', '放弃修改', 757, 15, {
      align: 'center',
      color: green,
      h: 44,
      behavior: act('discard'),
      visibleWhen: { group, condition: 'changed' },
    }),
  ])
  const plan = phone('plan', '推荐生效计划', [
    {
      id: 'success',
      type: 'icon',
      icon: 'Check',
      x: 24,
      y: 139,
      w: 54,
      h: 54,
      color: green,
      bg: lime,
      radius: 27,
      size: 29,
    },
    text('title', '兴趣方向已保存', 208, 30, { h: 48, weight: 720 }),
    text('detail', '今天的推荐不变，随时可以再调整。', 260, 15, { color: muted }),
    { id: 'tomorrow-card', type: 'rect', bg: green, x: 24, y: 327, w: 342, h: 152, radius: 24 },
    text('tomorrow', '明天起生效', 348, 15, { x: 46, w: 298, color: lime, weight: 610 }),
    text('selection', '', 385, 19, {
      x: 46,
      w: 298,
      h: 68,
      color: '#ffffff',
      weight: 600,
      behavior: act('saved'),
    }),
    { id: 'today-card', type: 'rect', bg: wash, x: 24, y: 492, w: 342, h: 120, radius: 24 },
    text('today', '今天的方向', 511, 15, { x: 46, w: 298, color: muted }),
    text('current', '基础科学、医药卫生、工业技术', 549, 18, { x: 46, w: 298, weight: 600 }),
    button('again', '再次修改', 694, { link: 'edit', behavior: act('discard') }),
    text('tip', '以最后一次保存的结果为准', 757, 14, { h: 44, align: 'center', color: muted }),
  ])
  return {
    groups: [
      {
        id: group,
        name: '兴趣方向',
        min: 3,
        max: 5,
        requireChange: true,
        activeBg: green,
        activeColor: '#ffffff',
      },
    ],
    pages: [edit, plan],
  }
}
