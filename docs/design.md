# 原型数据契约

网页和 MCP 使用同一份 JSON。原型保存页面、图层、选择规则与跳转，不执行 HTML、脚本或远程图片。开发时请把需求里的页面名和稳定的页面 ID 一起引用。移动图层或重命名页面时保留已有 ID，避免丢失批注和跳转位置。

## 设计交付依据

从「需求文档」整理范围，进入「设计」后在画布右上角「稿件」中选交付依据。小屏可在侧栏或「交付 → 设置依据」操作。默认按原型直接开发，不增加审批步骤。已保存项目可以继续制作 UI 稿，共用画板 ID、交互、评论与图片，旧版原型只读。再次打开「稿件」可以回看原型和差异。切换依据不会还原画面，若要回退请使用历史版本。更改随新版本提交评审。

根字段 `guide` 可省略。省略代表直接按原型开发。制作 UI 稿时写入 `{"kind":"ui","sourceVersion":3}`，版本号为本项目已保存的原型版本，在 1 和本次操作的 baseVersion 之间。新建或导入项目没有原项目的版本历史，应改为 `{"kind":"ui"}`。

外部设计稿使用 `{"kind":"figma","fileKey":"Example123","nodeId":"1-2","versionId":"12345678"}`。文件标识为 6–64 位英文字母或数字。画框和版本标识均可省略。画框用两段 1–16 位数字以短横线连接，版本为 1–32 位数字字符串。没有指定版本时，链接跟随外部文件更新。仅关联链接，Forma 不读取、同步或代管外部文件，打开仍需 Figma 访问权限。项目、分享页和工程导出均可读这些标识。请勿粘贴凭据。离线演示只包含 Forma 画板，不含关联链接。

## 最小可交互原型

```json
{
  "pages": [
    {
      "id": "home", "name": "首页", "device": "app", "width": 390, "height": 844,
      "elements": [
        {"id":"hero","type":"image","x":20,"y":64,"w":350,"h":320,"radius":24,"src":"/images/alps.webp","shade":true},
        {"id":"title","type":"text","x":40,"y":309,"w":300,"h":48,"text":"探索阿尔卑斯山","size":28,"weight":700,"color":"#ffffff"},
        {"id":"more","type":"button","x":20,"y":404,"w":350,"h":52,"text":"查看详情","bg":"#007aff","color":"#ffffff","link":"detail"}
      ]
    },
    {
      "id": "detail", "name": "详情", "device": "app", "width": 390, "height": 844,
      "elements": [
        {"id":"back","type":"icon","x":20,"y":60,"w":44,"h":44,"icon":"ChevronLeft","link":"home","size":24},
        {"id":"name","type":"text","x":72,"y":60,"w":270,"h":44,"text":"路线详情","weight":600,"size":22}
      ]
    }
  ]
}
```

## 页面

- 顶层 `pages` 数组包含 1–50 个页面。第一个页面为演示起点，其余按数组顺序排列。
- 每页必填 `id`、`name`、`device`、`width`、`height` 和 `elements`。页面 ID 在原型内唯一，图层 ID 在所属页面内唯一。两者限 1–64 位英文字母、数字、下划线或连字符。名称限 1–80 字符。
- `device` 取 `app`、`h5` 或 `web`。宽高为 240–3000 的整数像素。常用尺寸为 390 × 844、390 × 760 和 1280 × 820。App 自动绘制顶部状态栏与底部手势条，重要控件避开顶部 54 和底部 34 像素。
- 每页 `elements` 数组包含 0–300 个图层，数组末尾位于最上方。移除页面时同步清理其他页面指向该页的链接。批注坐标 `x`、`y` 是相对于整张画板宽高的 0–1 比例，图层坐标用像素。

## 图层

每个图层必须提供 `id`、`type`、`x`、`y`、`w` 和 `h`。坐标从左上角起算，全部使用整数。横纵坐标为 0–3000，宽高为 1–3000。保持在页面边界内，超出部分会裁切。

| type | 用途 |
| --- | --- |
| text | 纯文本，可换行，超出图层裁切 |
| button | 文字按钮，默认蓝底白字 |
| rect | 圆角矩形，用作背景、分隔线、色块 |
| icon | Lucide 图标，名称见下 |
| image | 等比居中裁剪的图片 |
| input | 未设置行为和跳转时允许在演示模式下临时输入，text 为占位文字，离开页面后清空 |
| hotspot | 透明点击区域，通常放在多层内容上方 |

可选字段如下。

| 字段 | 约束与含义 |
| --- | --- |
| name | 图层列表中的自定义名称，1–80 字符，不能全为空白。改名保留图层 ID 和画面文字 |
| locked | 布尔值，默认 false。编辑器锁定防止误操作，演示中的点击和跳转照常生效 |
| hidden | 布尔值，默认 false。为 true 时图层不显示、不响应点击，优先于 visibleWhen 和 effect.show |
| groupId | 同一页面内用相同 ID 标记一组图层，限 1–64 位英文字母、数字、下划线或连字符。每层最多属于一个组合，允许只剩一层 |
| text | 最多 5,000 字符的纯文本，建议短句。用于带跳转的图标、图片和热区时作为无障碍标签 |
| color、bg | 字色和底色，使用 #rrggbb 或 #rrggbbaa |
| size、weight | 字号或图标大小 8–120，字重 100–900，整数 |
| align | left、center 或 right |
| radius | 圆角半径 0–1500，整数像素 |
| src | 内置 /images/alps.webp、/images/coast.webp、/images/kyoto.webp、/images/dock.webp，本项目已保存的 `/api/projects/{projectId}/assets/{assetId}`，或 JPEG、PNG、WebP 的 base64 data URI。内嵌文件解码后上限 400 KiB，整份原型 JSON 上限 6 MiB |
| shade | 图片下半部加深，方便叠放白色文字，布尔值 |
| link | 点击后跳转的页面 ID，演示模式生效，空值请省略该字段 |
| behavior | 选择组绑定，可与 link 共存，见下表 |
| visibleWhen | 仅在条件成立时显示图层，可独立使用，也可与 behavior、link 同时使用 |
| animation | 图层进入、显示或点击时播放的有限关键帧动画，见下节 |
| effect | 绑定变量、计算文案和条件、触发状态机、调用已配置的接口或设置转场 |
| icon | House Compass Search Map MapPin Heart Bookmark User CircleUser Clock Calendar CalendarDays Sun Cloud Camera Image Star Plane Coffee ShoppingBag ShoppingCart Gift Bike Car Building2 Globe Bell Mail MessageCircle Settings Menu ChevronLeft ChevronRight ArrowLeft ArrowRight ArrowUpRight X Plus Check Share SquarePen Ellipsis Sparkles Eye Lock Play |

## 图层关键帧

`animation` 和 `effect.transition` 可以独立使用。前者作用于一个图层，后者针对画板跳转或交互引起的显示变化。例如让标题延迟 120 毫秒出现，先略微放大再回到原尺寸，可在 `apply_design` 的 `operations` 中使用以下操作。

```json
{
  "op": "update_layer",
  "pageId": "home",
  "layerId": "title",
  "set": {
    "animation": {
      "trigger": "enter",
      "duration": 520,
      "delay": 120,
      "iterations": 1,
      "easing": "ease-out",
      "frames": [
        { "at": 0, "x": 0, "y": 16, "scale": 80, "rotate": -8, "opacity": 0 },
        { "at": 75, "x": 0, "y": 0, "scale": 106, "rotate": 2, "opacity": 100 },
        { "at": 100, "x": 0, "y": 0, "scale": 100, "rotate": 0, "opacity": 100 }
      ]
    }
  }
}
```

- 所示字段全部必填，数字均为整数。`enter` 用于进入画板和条件满足后重新出现，`tap` 用于点击或键盘激活。点击跳转照常执行，无须等动画结束。热区不支持动画，输入框只支持入场。
- 每次时长为 160–10000 毫秒，起始延迟为 0–5000 毫秒，播放 1–3 次。每段缓动可取 `linear`、`ease-in`、`ease-out` 或 `ease-in-out`，整条轨道采用同一曲线。
- 关键帧为 2–12 个。`at` 是时间百分比，首尾为 0 和 100，必须递增。`x`、`y` 是相对设计坐标的位移，各限 ±3000 像素。缩放为 1–300%，旋转为 ±1080 度，不透明度为 0–100%。末帧必须和示例的末帧相同，最终位置、大小和可见性由设计稿决定。
- 将 `set.animation` 设为 `null` 可移除动画。多人同时调整同一条轨道时，按完整轨道处理冲突。`inspect_design` 的页面摘要提供 `animatedLayerCount`。网页与离线演示都遵循系统的减少动态效果设置。

## 组织图层

图层组合 `groupId` 用于编辑器中的整体选择和移动。同名组合在不同页面各自独立。成员的坐标始终相对画板。通过 MCP 设置 `groupId` 时不会自动重排。编辑器使用「组合」时会把所选图层集中到原选区最上层所在的位置，保留成员之间的层叠顺序。顶层 `groups` 及 `behavior.group` 控制演示时的单选和多选，两种分组互不影响。

锁定和隐藏都不会限制数据读取。有项目读取权限的人仍能在原型数据中查看隐藏层及其配置。MCP 编辑权限可修改锁定图层，应先核对用户意图。请勿将秘密放在隐藏层中。

下面的 `apply_design` 示例把上方最小原型的背景图和标题组成一组，改标题的图层名并将其移到最上层。给每个成员设置 `groupId: null` 可解组。整体移动时，在同一批里用多条 `move_layer` 为成员分别指定新的绝对坐标，保持相同的位移量。

```json
{
  "baseVersion": 1,
  "summary": "将封面和标题组合，并把标题置顶",
  "dryRun": true,
  "aliases": {"cover":"hero_block"},
  "operations": [
    {"op":"update_layer","pageId":"home","layerId":"hero","set":{"groupId":"$cover"}},
    {"op":"update_layer","pageId":"home","layerId":"title","set":{"groupId":"$cover","name":"封面标题"}},
    {"op":"move_layer","pageId":"home","layerId":"title","index":2}
  ]
}
```

## 在一张画板上选择和提交

用顶层可选数组 `groups` 定义 0–64 个选择组。每组有唯一 `id`（格式同页面 ID）、`name`（1–60 字符）、整数 `min`、`max`，满足 0 ≤ min ≤ max 且 max 为 1–100。max 为 1 时单选，选择新项会替换原项。多选达到上限后需先取消一项。min 只在提交时检查。可选的 `activeBg`、`activeColor` 分别指定选中底色、字色，格式同图层颜色。布尔值 `requireChange` 默认为 false，设为 true 时仅在选中集合与上次提交不同时允许提交。

图层的 `behavior` 对象必填 `group`（已定义的组 ID）和 `kind`。只有 `option` 能额外指定 `value`（格式同图层 ID，默认取本层 ID）和 `initial`（是否默认选中，布尔值）。同组相同值跨图层、跨页共享，任一处 `initial: true` 即默认选中。去重后的默认数不能超过 max。跨页重用图层 ID 时，请确认要共享选项，或显式设置不同的 value。

| kind | 演示行为 |
| --- | --- |
| `option` | 点击选择，再次点击取消。图层 text 用作选项名称 |
| `count`、`hint` | 自动显示已选数量与上限、还需几项或能否提交 |
| `values`、`saved` | 按选项出现顺序展示当前选择、最近一次提交的选择。为空时可用 text 作占位 |
| `submit` | 校验通过后，将当前选择提交到本次演示的内存 |
| `clear` | 清空当前选择，保留已提交的选择 |
| `discard` | 放弃本次更改，回到已提交的选择 |
| `reset` | 同时把当前选择与已提交的选择恢复为默认值 |

初始时，当前和已提交的集合都取默认选择。页面间跳转可沿用同一组状态。若图层还设置了 `link`，会先处理行为，超出上限或未满足提交条件时留在原页。计数、提示与列表本身仅用于展示，可单独添加跳转。各人独立演示，选择结果不会写入版本、协作草稿或业务系统。

绑定后的图层可在 `text` 里使用 `{{count}}`、`{{min}}`、`{{max}}`、`{{values}}`、`{{saved}}`。含上述占位符时优先使用自定义文案，如 `提交（{{count}}/{{max}}）`。希望自动显示缺少几项时，用 `hint` 并省略 text。

在图层的 `visibleWhen` 中指定已有选择组 `group` 和一个 `condition`。条件使用演示时的当前选择。隐藏的图层不接受点击。显示条件和点击行为可以引用不同的组。

| condition | 显示时机 |
| --- | --- |
| `selected`、`unselected` | 指定选项已选或未选。必须再传 `value`，对应 option 的 value 或省略它时的图层 ID |
| `valid`、`invalid` | 可提交或不可提交，与 submit 规则一致，含 requireChange |
| `changed`、`unchanged` | 当前集合与上次提交不同或相同 |
| `empty`、`filled` | 未选任何项或已选至少一项 |

只有前两个条件允许传 value。可在同一位置放置分别使用 `valid` 与 `invalid` 的图层，展示互斥内容。以下示例中的说明只在选中经济财政时出现，放弃按钮只在有改动时出现。

以下 `apply_design` 示例适合 v1 只有一张空白画板 `p1` 的项目。进入演示后选中第四项再提交，取消第一项查看已提交值，再点放弃。试着只选两项，确认提交不可用。

```json
{
  "baseVersion": 1,
  "summary": "在同一页验证三到四个兴趣方向的选择与提交",
  "dryRun": true,
  "groups": [{"id":"interest","name":"兴趣方向","min":3,"max":4,"requireChange":true,"activeBg":"#194b40","activeColor":"#ffffff"}],
  "operations": [
    {"op":"update_page","pageId":"p1","set":{"name":"兴趣方向","device":"app","width":390,"height":844}},
    {"op":"create_layer","pageId":"p1","layerId":"total","set":{"type":"text","x":20,"y":76,"w":350,"h":44,"text":"兴趣方向 · 已选 {{count}} / {{max}}","behavior":{"group":"interest","kind":"count"}}},
    {"op":"create_layer","pageId":"p1","layerId":"tech","set":{"type":"button","x":20,"y":144,"w":168,"h":48,"text":"工业技术","bg":"#edf1f3","color":"#193329","behavior":{"group":"interest","kind":"option","initial":true}}},
    {"op":"create_layer","pageId":"p1","layerId":"health","set":{"type":"button","x":202,"y":144,"w":168,"h":48,"text":"医药卫生","bg":"#edf1f3","color":"#193329","behavior":{"group":"interest","kind":"option","initial":true}}},
    {"op":"create_layer","pageId":"p1","layerId":"arts","set":{"type":"button","x":20,"y":208,"w":168,"h":48,"text":"人文艺术","bg":"#edf1f3","color":"#193329","behavior":{"group":"interest","kind":"option","initial":true}}},
    {"op":"create_layer","pageId":"p1","layerId":"economy","set":{"type":"button","x":202,"y":208,"w":168,"h":48,"text":"经济财政","bg":"#edf1f3","color":"#193329","behavior":{"group":"interest","kind":"option"}}},
    {"op":"create_layer","pageId":"p1","layerId":"hint","set":{"type":"text","x":20,"y":272,"w":350,"h":44,"behavior":{"group":"interest","kind":"hint"}}},
    {"op":"create_layer","pageId":"p1","layerId":"plan","set":{"type":"text","x":20,"y":340,"w":350,"h":96,"text":"已提交 · {{saved}}","behavior":{"group":"interest","kind":"saved"}}},
    {"op":"create_layer","pageId":"p1","layerId":"finance-note","set":{"type":"text","x":20,"y":452,"w":350,"h":56,"text":"经济财政包含金融、税收与财政政策。","visibleWhen":{"group":"interest","condition":"selected","value":"economy"}}},
    {"op":"create_layer","pageId":"p1","layerId":"cancel","set":{"type":"button","x":20,"y":716,"w":100,"h":52,"text":"放弃","bg":"#edf1f3","color":"#193329","behavior":{"group":"interest","kind":"discard"},"visibleWhen":{"group":"interest","condition":"changed"}}},
    {"op":"create_layer","pageId":"p1","layerId":"save","set":{"type":"button","x":134,"y":716,"w":236,"h":52,"text":"提交（{{count}}）","behavior":{"group":"interest","kind":"submit"}}}
  ]
}
```

## 变量、状态机和表达式

带输入、计算或异步结果的页面可在同一画板上呈现多种状态。顶层可选的 `variables`、`machines` 分别为最多 128 个变量、32 个状态机的数组。两者都要提供 `id`（英文字母或下划线开头，后续可加数字，共 1–40 位）和 `name`（1–60 字符）。两类 ID 不能重名，保留字有 `true`、`false`、`__proto__`、`constructor`、`prototype`。表达式直接写 ID，变量读出当前值，状态机读出当前状态名。演示中的值仅供本次会话使用。

- 变量的 `initial` 必填，初值决定写入类型。可用布尔值、绝对值不超过 9007199254740991 的数字，或最多 5000 字符的字符串。
- 状态机的 `states` 包含 1–64 个不同状态名，`initial` 必须是其中之一。`rules` 包含 0–256 条规则，每条必填 `from`、`event`、`to`，可选 `guard` 和 `set`。状态名和事件名仅用汉字、英文字母、数字、下划线或连字符，长度 1–40。
- 从上到下匹配当前状态和事件，执行首条未设 guard 或 guard 为真的规则。先计算该规则的 set，再进入 to 状态。无匹配时停止本次操作。将带条件的规则放在无条件规则之前。

图层的 `effect` 至少提供一项设置。下表中的表达式在 JSON 里都要写成字符串，例如 `"qty + 1"`。如需固定文字，表达式里也要带引号，例如 `"'已完成'"`。

| 属性 | 含义 |
| --- | --- |
| `bind` | 仅 input 可绑定已有的字符串或数字变量。输入框不能同时设置 link、behavior、set、machine 或 request |
| `text` | 用表达式计算图层显示文字，可返回任意标量 |
| `show`、`enable` | 布尔表达式，分别控制显示和可用性。与 visibleWhen 共存时仍需满足原显示条件 |
| `set` | 变量 ID 到表达式的对象，最多 32 项。所有右值都读取本次赋值前的值，再一起更新。变量类型必须保持一致，不能直接写状态机 |
| `machine`、`event` | 成对指定已声明的状态机 ID 和事件名，图层 set 完成后触发 |
| `request` | 状态机事件处理后向管理员配置的接口发送请求，见下文 |
| `transition` | 对象必填 kind 和 duration，支持 fade、left、right、up、down、scale，时长为 80–1200 毫秒整数。可用于同页状态变化或配合 link 跨页转场 |

表达式限 1–500 字符、200 个词元、32 层嵌套。支持十进制数字、布尔值、单双引号字符串、标识符和括号。可转义引号、反斜线、换行、制表和回车。禁止脚本、属性访问、任意函数调用和赋值。

- 优先级从高到低为一元 `!`、正负号，乘除余 `* / %`，加减 `+ -`，数值比较 `< <= > >=`，同类型相等比较 `== != === !==`，逻辑与 `&&`，逻辑或 `||`，条件 `?:`。加号只要一侧为字符串就拼接文字。逻辑和条件判断要求布尔值，三元表达式的两个返回分支需同类型。
- 可用 `len(文字)`、`trim(文字)`、`round(数字)`、`round(数字, 小数位)` 及接收 1–16 个数字的 `min`、`max`。小数位为 0–10 的整数。预检会检查所有分支的语法、引用和类型，除零、数值越界或实际响应类型不符等仍需在演示中检查。

## 查询会议室时段

`effect.request.api` 使用 `design_schema.connectors` 中的接口 ID。只有服务器管理员能配置目标地址和凭据。接口 ID 和参数名均使用英文字母或下划线开头的 1–64 位标识，可含数字与连字符，禁用 `__proto__`、`constructor`、`prototype`。原型中不要放 URL、令牌或个人数据。

| request 属性 | 含义 |
| --- | --- |
| `params` | 参数名到表达式，需与清单参数名完全一致。无参数时可省略 |
| `map` | 变量 ID 到响应字段路径，如 `{"title":"items.0.title"}`。路径最多 256 位、16 段，段名同参数名格式或为从 0 起的数组下标，最多 9 位且无多余前导零 |
| `error` | 接收错误说明的字符串变量，不能同时出现在 map 中 |
| `success`、`failure` | 可选。响应成功或失败时触发同一状态机上的对应事件。使用回调时须先在 effect 设置 machine 和发起请求的 event |

params 和 map 各最多 32 项。发起前，先计算参数，恢复响应变量的初值并清空错误。映射全部成功才写入结果。路径缺失、类型不符或请求出错时进入失败流程。MCP 只保存和检查声明。浏览器中具备项目编辑权限的人调用接口时会实际访问业务服务，提交、取消等操作可能改变业务数据。

下面的 `apply_design` 示例以 v1 空白页 `p1` 为起点。它使用 `slots` 查询未来 1–3 天的 10 点会议室。先用预检确认当前项目已配置这一接口，保存后再进入演示。

```json
{
  "baseVersion":1,
  "summary":"同页输入、查询、显示可用时段和重试",
  "dryRun":true,
  "variables":[
    {"id":"day","name":"几天后","initial":1},
    {"id":"free","name":"可预约","initial":false},
    {"id":"date","name":"查询日期","initial":""},
    {"id":"message","name":"错误提示","initial":""}
  ],
  "machines":[{"id":"lookup","name":"会议室余量","states":["待查询","查询中","完成","失败"],"initial":"待查询","rules":[
    {"from":"待查询","event":"查","to":"查询中","guard":"day >= 1 && day <= 3"},
    {"from":"完成","event":"查","to":"查询中"},
    {"from":"失败","event":"查","to":"查询中"},
    {"from":"查询中","event":"成功","to":"完成"},
    {"from":"查询中","event":"出错","to":"失败"}
  ]}],
  "operations":[
    {"op":"create_layer","pageId":"p1","layerId":"days","set":{"type":"input","x":20,"y":100,"w":340,"h":52,"text":"几天后（1–3）","effect":{"bind":"day","enable":"lookup != '查询中'"}}},
    {"op":"create_layer","pageId":"p1","layerId":"search","set":{"type":"button","x":20,"y":180,"w":340,"h":52,"effect":{
      "text":"lookup == '查询中' ? '查询中…' : '查询 10 点时段'",
      "enable":"lookup != '查询中' && day >= 1 && day <= 3 && day % 1 == 0",
      "machine":"lookup","event":"查","transition":{"kind":"fade","duration":180},
      "request":{"api":"slots","params":{"day":"day","slot":"10"},"map":{"free":"available","date":"date"},"error":"message","success":"成功","failure":"出错"}
    }}},
    {"op":"create_layer","pageId":"p1","layerId":"result","set":{"type":"text","x":20,"y":260,"w":340,"h":90,"effect":{"show":"lookup == '完成' || lookup == '失败'","text":"lookup == '失败' ? message : date + (free ? ' 可预约' : ' 已约满')"}}}
  ]
}
```

## 网页操作

- 在评审画布中选择图层可查看大小、颜色和复制 CSS。批注工具可以点击具体位置，或点击页面标题标记页面中心。
- 进入「设计」后点击「编辑」，用下方工具栏添加图层。拖动图层改变位置，拖右下角手柄调整大小。用「图层」面板选择被遮挡的元素，用「页面」面板设置设备、尺寸、顺序或复制整页。
- 选中图层后，方向键每次移动 1 像素，配合 Shift 移动 10 像素。Delete 或退格键删除，⌘D 复制。⌘Z 撤销，⇧⌘Z 重做。非 Mac 键盘可用 Ctrl 替代 ⌘。
- 选中图层后打开「交互」设置选择组和行为。用「连线」选择起点图层，拖动闪电到目标画板，或直接从列表选择目标。移除连线会保留行为。
- 点击演示按钮验证页面路径。眼睛图标会标出可点击区域。「全屏」会请求浏览器全屏，浏览器拒绝时铺满当前窗口。按 Esc 退出全屏。
- 「完成」仅退出编辑模式。点击顶栏「保存」或按 ⌘S 提交版本。访客体验时可以登录并保存为自己的项目。

## AI 局部修改

1. 调用 `read_project`，获取保存版本 `version` 和待改页面 ID。调用 `inspect_design`，检查跳转与布局。读取指定版本时传 `version`，不传默认读取当前保存版。
2. 用 `apply_design` 提交 1–500 条有序操作。必填 `baseVersion`、`summary`（1–500 字）和 `operations`。可选 `title`、`document`、`groups`、`variables`、`machines` 各自整体替换，省略则保留。仅修改后三种定义可传 `operations: []`。清空定义传空数组并同批解除引用。整体替换原型时可用 `update_project`。
3. 默认 `dryRun: true`，校验后回滚。向用户说明变动范围和 `inspection.issues`，核对后再把同一请求的 `dryRun` 设为 `false`。成功会保存一个新的草稿版本。任何一步失败整批不保存。若基础版本已过期或网页上有未保存的协作内容，先协调确认，重读后再合并。
4. 用 `inspect_design` 复检新版本，在浏览器实际演示入口、返回路径和触控范围。绑定 request 的操作可触发真实业务请求，演示前请核对接口用途和允许发送的数据。

每条操作都传 `op` 和 `pageId`。图层操作另传 `layerId`。创建时提供新 ID，后续使用原 ID。索引从零开始，指定移动完成后的顺序。新建时省略 `index` 则追加到末尾。

| op | 其他参数和行为 |
| --- | --- |
| `create_page` | `set` 提供 name、device、width、height，可含完整 elements 数组，省略则为空页。可选 index |
| `duplicate_page` | `sourcePageId` 为来源页，`pageId` 为新页。可选 `index` 指定顺序，`set` 仅支持 name，省略时沿用原名 |
| `update_page` | `set` 仅传需要修改的 name、device、width、height |
| `move_page` | 必填 index。移动到 0 会改变演示起点 |
| `delete_page` | 移除整页。请在同一批内清除或改写所有入站跳转，最终至少保留一页 |
| `create_layer` | `set` 必填 type、x、y、w、h，可加上表的可选字段。可选 index |
| `update_layer` | `set` 只传改动字段，behavior、visibleWhen、effect 各自整体替换。传 `{"effect":null}` 清除该层 effect，保留 link、behavior 和 visibleWhen。其他可选属性同理。不能更换 ID |
| `move_layer` | 至少提供 x、y、index、toPageId 之一。坐标为绝对像素，同页仅移动坐标时保留顺序。跨页保留图层 ID，移除 groupId。目标页已有相同图层 ID 则失败 |
| `delete_layer` | 移除指定图层 |
| `set_link` | target 为目标页面 ID，空字符串取消跳转。目标可在稍后同批创建 |

可选的 `aliases` 只在本次调用内生效。示例中的 `"$start"` 等价于 `"home"`。适用于 pageId、sourcePageId、layerId、toPageId、target、set.link、set.groupId、groups 中的 id、behavior 和 visibleWhen 中的 group 与 value，以及整页创建时图层的 id、link、groupId。别名直接映射到稳定 ID，不递归。图片可原样沿用内嵌引用 `forma-image:页面ID:图层ID`，也可以在 `set.src` 写 `asset:图片ID` 引用本项目已保存的图片。两种图片引用都不能指向其他项目。

需要独立布局时可用 `duplicate_page`。副本取自该操作执行时的页面，保留图层 ID、顺序、图片、行为与跨页跳转。原来指向自身的跳转随副本指向新页。后续设计修改互不影响，批注仍属于原版本。演示时同组同值的选项仍会联动。复制时总页数不超过 50，来源页最多 300 个图层。单批累计复制的页面 JSON 最多 6 MiB，删除副本也计入限额。已有内嵌图片复制时先按引用计量，还原后整份原型仍须满足 6 MiB 上限。

下面的演练适合初始版本为 1、仅有一张空白 `home` 画板的项目。实际编辑前应替换为读到的版本号和 ID。

```json
{
  "baseVersion": 1,
  "summary": "加入文献详情、收藏与返回检索的路径",
  "dryRun": true,
  "aliases": {"start":"home", "paper":"detail"},
  "operations": [
    {"op":"update_page","pageId":"$start","set":{"name":"文献检索"}},
    {"op":"create_layer","pageId":"$start","layerId":"result","set":{"type":"button","x":20,"y":150,"w":350,"h":60,"text":"查看检索结果","link":"$paper"}},
    {"op":"create_page","pageId":"$paper","set":{"name":"文献详情","device":"app","width":390,"height":844}},
    {"op":"create_layer","pageId":"detail","layerId":"save","set":{"type":"button","x":20,"y":700,"w":350,"h":52,"text":"收藏并查看"}},
    {"op":"set_link","pageId":"detail","layerId":"save","target":"saved"},
    {"op":"create_page","pageId":"saved","set":{"name":"我的收藏","device":"app","width":390,"height":844,"elements":[
      {"id":"back","type":"button","text":"返回检索","x":20,"y":700,"w":350,"h":52,"link":"$start"}
    ]}}
  ]
}
```

## 检查结果

`inspect_design` 可传 `pageId`，或同时传 `pageId`、`layerId` 获取单层属性与索引。可达性始终从原型第一页计算。返回原型总页数、总图层数、入口、页面去向、可达性和检查结果。每次保留前 100 条问题，`issueCount` 为匹配的总数，`truncated` 表示是否截断。问题较多时请按页或图层查询。

各页的 `layerCount` 包含隐藏层，`hiddenLayerCount` 和 `lockedLayerCount` 分别统计隐藏层和锁定层。查询指定页面时，`layerGroups` 按该页的图层组合 ID 列出由底到顶的成员 ID。隐藏层仍保留属性和交互配置，但不计入可点击区域和可达路径。全页隐藏会提示 `empty_page`。

有选择组时，`groups` 返回完整定义，`groupStats` 按组 ID 返回跨页去重的 `optionCount` 和 `initialCount`。当前查询范围内，`bindings` 按图层列出 pageId、layerId 和已绑定的 behavior、visibleWhen、effect 及关联 link，最多 300 条。`bindingCount` 为总数，`bindingsTruncated` 为 true 时请按页读取。选择组问题的 `issues[].groupId` 指向选择组，图层属性的 `groupId` 指向图层组合。按页或图层查询时只提示所绑定选择组的问题。

`variableTypes` 按变量 ID 返回类型，`machineStats` 按状态机 ID 列出初始状态、状态数、规则数和静态可达状态。检查所有声明的事件，不求值 guard。变量、机器及规则的完整定义可用 `read_project` 读取。表达式及 effect 中的引用要使用真实 ID，不展开 aliases。`apiIds` 列出查询范围内声明的接口，编辑权限下还会对照当前接口清单检查。

| 代码 | 需要确认的内容 |
| --- | --- |
| `empty_page`、`unreachable` | 页面为空，或沿已声明的点击跳转无法从第一页到达 |
| `dead_end`、`self_link`、`inactive_hotspot` | 多页原型中某页没有指向其他页面的出口、跳转回自身、透明热区未配置目标 |
| `out_of_bounds` | 图层超出画板右侧或底部 |
| `overlap` | 可点击行为、跳转或输入框在可见画板内重叠，layerId 位于 otherLayerId 上方 |
| `small_target` | App 或 H5 的可见交互区域宽或高小于 44 设计像素 |
| `empty_group`、`insufficient_options` | 选择组未绑定任何选项，或去重后的选项数不足最少选择数 |
| `unchangeable_group` | 所有选项必选且默认已选，无法满足修改后才能提交的条件 |
| `missing_visibility_option` | 显示条件引用的选项值在该组所有页面中都不存在 |
| `unreachable_state`、`shadowed_rule` | 无法从初始状态到达，或相同起点和事件的无条件规则挡住后续规则 |
| `unknown_connector`、`connector_params` | 当前项目缺少该接口，或请求参数名与清单不符。可保存待配置方案，实际调用前需修正 |

检查重叠时会考虑互斥的显示条件。同组同值的正反 `visibleWhen` 条件可以共用点击区域。对于 `effect.show`，检查器可证明同一状态机的两条条件互斥，例如 `booking == '可预约' || booking == '提交中'` 与 `booking == '已预约'`。它检查机器的所有声明状态，包括初始状态之外的状态。支持普通字符串和布尔字面量、相等与不等比较、`!`、`&&`、`||` 及括号。引用其他变量、多台状态机或使用函数等复杂表达式时，检查器保留可能重叠的提示。仅设置 enable 不会隐藏图层。

上述检查为提示，允许产品有意保留流程终点或特殊层叠。可达性分析只读取声明的链接，不模拟输入、遮挡或运行状态。重复 ID、悬空跳转、非法字段、外部资源和超限内容会阻止保存。
