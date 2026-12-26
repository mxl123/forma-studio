import type { Thread } from './core'
import type { PrimarySample } from './edition'
import type { Design, Layer, Page } from './protoData'

const ink = '#262625'
const grey = '#696864'
const line = '#e7e6e2'
const wash = '#f5f5f2'
const green = '#416456'
const sage = '#e7efe9'
const rose = '#f6e4e5'
const berry = '#894652'
const group = 'project-access'
const permissions = [
  { value: 'viewer', icon: 'Eye', title: '仅查看', note: '阅读文档、浏览原型' },
  { value: 'commenter', icon: 'MessageCircle', title: '可评论', note: '查看内容、添加批注和参与讨论' },
  { value: 'editor', icon: 'SquarePen', title: '可编辑', note: '查看、评论和修改文档及原型' },
]
type Screen = 'members' | 'invite' | 'preview'

function label(
  id: string,
  text: string,
  x: number,
  y: number,
  w: number,
  h: number,
  size = 16,
  weight = 500,
  color = ink,
  align: Layer['align'] = 'left',
): Layer {
  return { id, type: 'text', text, x, y, w, h, size, weight, color, align }
}

function box(id: string, x: number, y: number, w: number, h: number, bg = line, radius = 0): Layer {
  return { id, type: 'rect', x, y, w, h, bg, radius }
}

function glyph(id: string, icon: string, x: number, y: number, w: number, color = grey, size = 21): Layer {
  return { id, type: 'icon', icon, x, y, w, h: w, size, color }
}

function badge(id: string, text: string, x: number, y: number, w: number, bg = wash, color = grey): Layer {
  return { ...label(id, text, x, y, w, 30, 14, 580, color, 'center'), bg, radius: 15 }
}

function screen(
  id: Screen,
  name: string,
  elements: Layer[],
  action: string,
  link: Screen,
  back?: Screen,
): Page {
  const leading: Layer = back
    ? { ...glyph('back', 'ChevronLeft', 12, 57, 44, ink, 25), link: back }
    : glyph('workspace', 'Building2', 23, 65, 28, ink)
  return {
    device: 'app',
    width: 390,
    height: 844,
    id,
    name,
    elements: [
      box('paper', 0, 0, 390, 844, '#ffffff'),
      leading,
      label('brand', 'Forma 工作台', 59, 63, 180, 32, 16, 590),
      badge('example', '示例项目', 278, 64, 88),
      label('title', name, 24, 117, 340, 52, 34, 720),
      ...elements,
      {
        id: 'action',
        type: 'button',
        text: action,
        x: 24,
        y: 743,
        w: 342,
        h: 56,
        size: 18,
        weight: 610,
        color: '#ffffff',
        bg: ink,
        radius: 16,
        link,
        behavior: { group, kind: id === 'invite' ? 'submit' : 'reset' },
      },
    ],
  }
}

function members(): Page {
  const people = [
    ['产', '产品经理', '负责人', rose, berry],
    ['设', '交互设计师', '可编辑', wash, ink],
    ['研', '客户端研发', '可评论', sage, green],
    ['测', '测试工程师', '可评论', wash, ink],
  ]
  return screen(
    'members',
    '项目成员',
    [
      label('count', '共 4 位成员', 24, 172, 300, 30, 16, 450, grey),
      ...people.flatMap(([initial, job, role, bg, color], i) => {
        const y = 229 + i * 80
        return [
          { ...label('avatar' + i, initial, 24, y + 14, 46, 46, 18, 620, color, 'center'), bg, radius: 23 },
          label('job' + i, job, 85, y + 19, 174, 36, 18, 590),
          label('role' + i, role, 270, y + 21, 96, 32, 16, 480, grey, 'right'),
          ...(i === people.length - 1 ? [] : [box('line' + i, 85, y + 76, 281, 1)]),
        ]
      }),
      box('privacy', 24, 581, 342, 99, wash, 18),
      glyph('lock', 'Lock', 40, 600, 26, green, 20),
      label('scope', '仅项目成员可访问', 77, 596, 270, 32, 17, 620),
      label('policy', '只有负责人可以邀请新成员。', 77, 632, 278, 28, 15, 450, grey),
    ],
    '邀请成员',
    'invite',
  )
}

function invite(): Page {
  return screen(
    'invite',
    '邀请成员',
    [
      label('caption', '为新成员设置项目访问权限', 24, 172, 342, 30, 16, 450, grey),
      {
        ...label('edit-warning', '请确认对方需要直接修改项目内容。', 24, 202, 342, 26, 15, 500, berry),
        visibleWhen: { group, condition: 'selected', value: 'editor' },
      },
      label('recipient-label', '邀请对象', 24, 238, 342, 30, 16, 620),
      box('person', 24, 279, 342, 76, wash, 16),
      { ...glyph('avatar', 'User', 40, 295, 44, berry, 22), bg: rose, radius: 22 },
      label('recipient', '视觉设计师', 98, 300, 218, 34, 18, 600),
      label('access', '项目权限', 24, 393, 140, 30, 16, 620),
      {
        ...label('selection', '必选 · {{count}} / {{max}}', 166, 393, 200, 30, 15, 480, grey, 'right'),
        behavior: { group, kind: 'count' },
      },
      ...permissions.flatMap(({ value, icon, title, note }, i): Layer[] => {
        const y = 435 + i * 88
        return [
          // The full row is one focusable control. Its accessible name also
          // supplies the preview, including the exact operations it grants.
          {
            ...box('permission' + i, 24, y, 342, 78, '#fafaf8', 16),
            type: 'hotspot',
            text: title + ' · ' + note,
            behavior: { group, kind: 'option', value, initial: value === 'viewer' },
          },
          glyph('symbol' + i, icon, 40, y + 14, 27, green),
          label('permission-title' + i, title, 79, y + 10, 207, 32, 18, 610),
          label('note' + i, note, 79, y + 42, 241, 27, 15, 440, grey),
        ]
      }),
      {
        ...label('missing-access', '请选择一项权限，再预览邀请。', 24, 697, 270, 30, 15, 500, berry),
        visibleWhen: { group, condition: 'empty' },
      },
    ],
    '预览邀请',
    'preview',
    'members',
  )
}

function preview(): Page {
  return screen(
    'preview',
    '邀请预览',
    [
      label('caption', '核对邀请对象和权限范围', 24, 172, 342, 30, 16, 450, grey),
      box('summary', 24, 242, 342, 353, wash, 22),
      { ...glyph('avatar', 'User', 161, 280, 68, berry, 34), bg: rose, radius: 34 },
      label('recipient', '视觉设计师', 36, 360, 318, 40, 23, 640, ink, 'center'),
      {
        ...label('role', '尚未选择权限', 44, 408, 302, 44, 15, 590, green, 'center'),
        bg: sage,
        radius: 14,
        behavior: { group, kind: 'saved' },
      },
      box('divider', 48, 470, 294, 1, '#deded9'),
      glyph('yes', 'Check', 46, 491, 26, green),
      label('allowed', '授权仅在当前项目生效', 84, 488, 268, 32, 16, 500),
      glyph('no', 'X', 46, 536, 26, grey),
      label('blocked', '不能邀请、移除成员或变更权限', 84, 533, 268, 32, 16, 500),
      label('notice', '仅供预览，不会发出真实邀请', 24, 642, 342, 32, 15, 460, grey, 'center'),
    ],
    '返回成员列表',
    'members',
    'invite',
  )
}

export function invitationDesign(): Design {
  return {
    groups: [{ id: group, name: '项目权限', min: 1, max: 1, activeBg: '#dceee4', activeColor: green }],
    pages: [members(), invite(), preview()],
  }
}

export const invitationDoc = `# 成员邀请

让项目负责人邀请同事参加评审，并在授权前看清对方可以访问和修改哪些内容。

## 01  [项目成员](#page/members)

成员列表显示当前项目的协作者和权限。仅项目负责人可见「邀请成员」入口。其他项目的成员不会自动获得访问权。

## 02  [邀请成员](#page/invite)

新邀请默认选中「仅查看」。本例中，负责人希望视觉设计师参与评审。在演示中，点选「可评论」，再点「预览邀请」核对权限。

一次只能选择一项权限。选择「可编辑」时提醒负责人确认修改权限。再次点选当前项可取消选择，此时显示必选提示，无法预览。

| 权限 | 允许的操作 |
| --- | --- |
${permissions.map(({ title, note }) => `| ${title} | ${note} |`).join('\n')}

所有受邀角色均无权管理成员。若对方已在项目内，引导负责人回到成员列表调整权限。

## 03  [邀请预览](#page/preview)

核对邀请对象、所选权限及允许的操作。返回上一步时保留已选权限。改选后再次预览，权限说明随之更新。

> 本示例不会发送邀请或修改实际权限。返回成员列表后重新邀请，默认选中「仅查看」。

## 验收条件

- [ ] 非负责人直接请求邀请接口时，服务端拒绝操作。
- [ ] 同一成员不会重复加入同一项目。
- [ ] 可评论成员无法通过网页或 MCP 修改文档和原型。
- [ ] 邀请确认前再次校验负责人的权限。`

export function invitationThreads(): Thread[] {
  const now = Date.now()
  const when = (minutes: number) => new Date(now - minutes * 60000).toISOString()
  const post = (author: string, body: string, minutes: number, ai = false) => ({
    author,
    body,
    createdAt: when(minutes),
    ai,
  })
  return [
    {
      id: 'ex1',
      version: 1,
      anchor: { type: 'page', pageId: 'members', x: 0.84, y: 0.849 },
      resolved: false,
      createdAt: when(12),
      messages: [
        post('林予安', '普通成员看到这里时，邀请按钮要置灰还是隐藏？', 12),
        post('许知夏', '直接隐藏。成员列表仍然可见，方便找到项目负责人。', 8),
      ],
    },
    {
      id: 'ex2',
      version: 1,
      anchor: { type: 'page', pageId: 'invite', x: 0.84, y: 0.849 },
      resolved: false,
      createdAt: when(37),
      messages: [post('周远', '从预览页返回后，能保留选中的「可评论」权限吗？', 37)],
    },
    {
      id: 'ex3',
      version: 1,
      anchor: { type: 'document', quote: '同一成员不会重复加入同一项目' },
      resolved: false,
      createdAt: when(55),
      messages: [
        post('陈序', '如果负责人连续点击两次，建议提示「成员已加入」，并保留第一次授予的权限。', 55, true),
      ],
    },
    {
      id: 'ex4',
      version: 1,
      anchor: { type: 'page', pageId: 'preview', x: 0.82, y: 0.52 },
      resolved: true,
      createdAt: when(115),
      messages: [post('许知夏', '预览中已列出可执行和受限的操作，方便核对权限。', 115)],
    },
  ]
}

export function invitationSample(): PrimarySample {
  return {
    detail: {
      id: 'sample',
      version: 1,
      kind: 'app',
      role: 'owner',
      status: 'review',
      title: '新功能评审 · 成员邀请',
      author: '许知夏',
      updatedAt: new Date().toISOString(),
      document: invitationDoc,
      design: invitationDesign(),
    },
    threads: invitationThreads,
    summary: '邀请流程首版评审',
    reviews: [
      { role: '设计', name: '林予安', topic: '邀请入口的可见范围' },
      { role: '研发', name: '周远', topic: '返回时保留已选权限' },
      { role: '测试', name: '陈序', topic: '重复邀请的处理' },
    ],
  }
}
