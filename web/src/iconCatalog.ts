import type { icons } from './protoArtboard'

export type IconName = keyof typeof icons

// First term is the label, the rest are search aliases. Keep in sync with
// the actual artboard glyphs, including the names used in imported designs.
const names: Record<IconName, string> = {
  House: '首页 主页 房子 家 home',
  Compass: '指南针 探索 导航',
  Search: '搜索 查找 放大镜',
  Map: '地图',
  MapPin: '定位 地点 位置 图钉',
  Heart: '爱心 喜欢 收藏 心形',
  Bookmark: '书签 收藏',
  User: '用户 我的 个人 头像',
  CircleUser: '圆形头像 用户 我的 个人',
  Clock: '时钟 时间',
  Calendar: '日历 日期',
  CalendarDays: '日程 日历 日期',
  Sun: '太阳 晴天 天气 亮度',
  Cloud: '云朵 天气 云端',
  Camera: '相机 拍照',
  Image: '图片 相册 照片',
  Star: '星星 收藏 评分 五角星',
  Plane: '飞机 出行 旅行',
  Coffee: '咖啡 杯子 饮品',
  ShoppingBag: '购物袋 商城',
  ShoppingCart: '购物车 商城',
  Gift: '礼物 礼品',
  Bike: '自行车 单车 骑行',
  Car: '汽车 驾驶 出行',
  Building2: '建筑 大厦 公司 楼房',
  Globe: '地球 全球 语言 网络',
  Bell: '通知 铃铛 消息',
  Mail: '邮件 邮箱 信封',
  MessageCircle: '消息 聊天 对话 气泡',
  Settings: '设置 齿轮',
  Menu: '菜单 列表',
  ChevronLeft: '返回 向左 左箭头 上一页',
  ChevronRight: '前进 向右 右箭头 下一页',
  ArrowLeft: '左箭头 向左 返回',
  ArrowRight: '右箭头 向右 前进',
  ArrowUpRight: '右上箭头 外链 跳转',
  X: '关闭 取消 叉号 删除',
  Plus: '加号 新建 添加',
  Check: '勾选 确认 对勾 完成',
  Share: '分享 发送',
  SquarePen: '编辑 写字 铅笔',
  Ellipsis: '更多 省略号',
  Sparkles: '闪光 星光 智能 AI',
  Eye: '查看 眼睛 显示 预览',
  Lock: '锁定 隐私 安全',
  Play: '播放 视频 演示',
}

export const iconNames = Object.keys(names) as IconName[]
export const iconLabel = (name: IconName) => names[name].split(' ')[0]
export function matchingIcons(search: string) {
  const tokens = search.toLowerCase().trim().split(/\s+/)
  return iconNames.filter((name) => {
    const terms = (name + ' ' + names[name]).toLowerCase()
    return tokens.every((token) => terms.includes(token))
  })
}

// On short touch screens reserve quick vertical swipes for scrolling.
// Hold first to drag straight up even when the grid itself can scroll.
export function iconGesture(touch: boolean, dx: number, dy: number, elapsed: number, canScroll: boolean) {
  if (Math.hypot(dx, dy) < (touch ? 8 : 4)) return 'pending'
  return touch && elapsed < 240 && canScroll && Math.abs(dy) > 2 * Math.abs(dx) ? 'scroll' : 'drag'
}
