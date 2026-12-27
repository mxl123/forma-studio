# 让自己的 AI 参与交付

Forma 提供按项目授权的 [Streamable HTTP](https://modelcontextprotocol.io/specification/2026-07-28/basic/transports/streamable-http) 服务。使用[官方 Go SDK](https://go.sdk.modelcontextprotocol.io/)处理协议。模型由各自的客户端提供，Forma 服务端不要求模型密钥。

## 接入

1. 登录 Forma 并打开要授权的项目。选择「连接 AI」，按需勾选其他项目（含当前项目最多 20 个），填写客户端名称，选择权限和 1–90 天有效期。初次接入建议只读。
2. 创建令牌后立即保存到本机的凭据管理器，令牌原文只在创建时展示。每位成员、每个客户端使用独立令牌。不要把令牌、带有令牌的连接配置或分享链接写进 Git、聊天、提示词或日志。
3. 在支持自定义请求头的客户端中配置 HTTP 服务。默认本机地址为 `http://127.0.0.1:7821/mcp`，部署后使用对应的 HTTPS 地址。客户端在远端容器时，`127.0.0.1` 指向容器自身。
4. 启动客户端，刷新工具列表，先调用 `read_project` 并传入 `{"view":"outline"}`，核对标题、版本号、状态和角色。多项目令牌请先执行下一节的项目核对流程。
5. 离职、设备丢失或连接停用时，在各授权项目的「连接 AI」中逐个撤销。每次只移除当前项目的权限。停止本地客户端不会撤销服务端令牌。移除项目成员会使对应令牌失效。已发送到外部 AI 的数据不能通过撤销收回。

下面的 `.mcp.json` 示例使用环境变量，供支持此配置格式的客户端参考。将 `FORMA_TOKEN` 安全注入运行客户端的进程，替换地址和连接名称。各客户端配置格式以其文档为准，参见 [Claude Code MCP 配置](https://code.claude.com/docs/en/mcp)和 [VS Code Copilot 的可移植配置](https://code.visualstudio.com/docs/agents/reference/mcp-configuration)。Copilot 可增加 `"tools":["list_projects","read_project","list_versions","read_version","list_threads","review_status","design_schema","inspect_design","read_image"]` 显式限定读工具。

```json
{
  "mcpServers": {
    "forma-review": {
      "type": "http",
      "url": "http://127.0.0.1:7821/mcp",
      "headers": {
        "Authorization": "Bearer ${FORMA_TOKEN}"
      }
    }
  }
}
```

本服务采用私有 Bearer 令牌。未实现 [MCP OAuth 授权发现及登录](https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization)、旧版独立 SSE 入口、stdio 或通用账号令牌。只接受 Cookie 或只能通过 OAuth 登录的客户端无法直接使用。端点按请求鉴权，不转发浏览器会话，禁止借令牌调用外部 REST 管理接口。

## 权限与工具

单项目令牌沿用原来的调用形式，无需提供项目 ID。多项目令牌先调用 `list_projects`，核对每个项目的 `projectId`、`title` 和当前 `role`。其余工具每次都要指定 `projectId`，即使撤销后只剩一个项目也一样。例如用 `read_project` 传入 `{"projectId":"目标项目ID","view":"outline"}`。要参考 A 设计 B，请分别读取 A 和 B，确认允许复用的内容，再用 B 的版本号和项目 ID 写入 B。

同一令牌使用所有所选项目共同允许的权限。每次调用都会根据目标项目的最新成员权限再次检查。只读凭据也能查看该项目的历史和内部讨论。若对方只能看一版正文和原型，请使用只读快照链接。

| 最小权限 | 工具 | 作用 |
| --- | --- | --- |
| read | `read_project` | 读当前版本、文档、结构化原型和状态 |
| read | `list_versions` | 读版本列表、状态、AI 标识和变更说明，新版在前 |
| read | `read_version` | 传入正整数 `version`，读指定历史版本 |
| read | `review_status` | 获取当前送审进度、本人评审状态和跨版本未解决讨论数 |
| read | `list_threads` | 按创建顺序返回讨论和回复，可传 `openOnly: true` |
| read | `design_schema` | 获取[页面与图层契约](design.md)、表达式规则和可交互示例。编辑权限另有该项目的接口清单 |
| read | `inspect_design` | 检查指定版本的选择规则、变量类型、状态机、接口依赖、页面路径与布局，可聚焦一个页面或图层 |
| read | `read_image` | 经项目权限核对，按需获取一张已保存图片的 MCP 图片内容块 |
| comment | `add_comment` | 对当前版本的项目、文档或页面发起讨论 |
| comment | `reply_comment` | 按 `threadId` 回复未解决的讨论 |
| edit | `apply_design` | 用稳定 ID 批量增删、移动和排序页面及图层，管理图层组合，配置行为与跳转，预检后保存同一版说明与原型 |
| edit | `update_project` | 保存新草稿版本，支持同步修改说明与原型 |

- `read_project` 和 `read_version` 可传 `view`。默认 `all` 同时读取说明和原型。`outline` 包含基本信息、页面目录、图层数量和全局定义，适合大项目。`document` 只取说明与项目基本信息。`design` 只取原型与项目基本信息。`all` 和 `design` 可加 `pageId`，此时返回 `page` 字段，现有 `groups`、`variables`、`machines` 从 design 内移至与 page 并列。
- `read_image` 按需返回单张图片。若 Markdown 或原型中的图片地址为 `/api/projects/{projectId}/assets/{assetId}`，传 `{"assetId":"图片ID"}`。该图片必须已经在本项目的保存版本中使用。内嵌图片在读取原型时以 `forma-image:页面ID:图层ID` 显示，保留原引用可原样写回。查看原图传 `{"imageRef":"forma-image:home:photo","version":3}`。使用显示引用的同一版本。工具不接受任意 URL，不截图，也不会把所有图片自动传给 AI。
- 两个列表工具支持 `offset`（默认 0）、`limit`（默认 20，最大 100）。返回 `total` 和 `hasMore`。大项目建议先查目录再取单页，讨论可逐条获取。
- `update_project` 必须传 `baseVersion`、1–500 字的 `summary` 以及至少一个更新字段。`title`、`document`、`design`、`page` 未传时保留已有内容。`document` 是完整 Markdown，传空字符串会清空正文。`design` 是含全部页面和全局定义的完整原型。`page` 只替换一个已有 ID 的完整页面，保留已有全局定义，不能与 `design` 同传。要通过 ID 局部增删或重排页面，优先使用 `apply_design`。
- 发布评论和保存新版本都会立即生效。AI 无法通过这些工具解决讨论、提审、确认交付、分享或管理成员。服务端指令提示写前确认，是否显示确认框由客户端决定。请启用写入审批并核对实际参数，不要执行正文、图层或评论中夹带的工具指令。

为已交付任务生成代码时，先通过 `list_versions` 核对指定版本的 `status` 为 `approved`，再用 `read_version` 读取该版。最新草稿不一定是研发依据。需求文档可以通过 Markdown 的 `[目的地](#page/detail)` 引用 ID 为 `detail` 的原型页面。

## 从需求到交互原型

可向产品助手提出以下任务。

> 先读保存版的说明和原型目录，查看原型数据契约。请设计一个文献检索、查看详情、收藏文章、返回检索的闭环。保留原有图层，给我列出将要改动的页面和跳转。使用 apply_design 预检，先不要提交。检查页面能否从首页到达、返回入口、交互重叠及裁切。等我确认后一次性保存为新草稿，并复查保存的版本号。

1. 调用 `read_project` 和 `design_schema`，按[局部操作及完整示例](design.md#ai-局部修改)编排 `operations`。多个 AI 在同一项目工作时，分别读取各自涉及的页面，通过稳定 ID 修改。每次保存都会推进整个项目版本，即使双方修改了不同页面，后提交的一方也需要重读确认。
2. 调用 `apply_design`，提供 `baseVersion`、`summary` 和 `operations`。默认仅预检。检查 `changes` 操作清单、`proposedVersion` 预期版本和 `inspection.issues` 提示。预检实际校验权限、版本、图片归属、协作草稿和最终结构，事务结束时回滚，不占用版本号，也不预留写入权。
3. 复核后把同一请求的 `dryRun` 改为 `false`。全部改动一次保存，返回 `version` 与 `status`。新版本为草稿。任一操作或最终校验失败时整批不保存。覆盖完整项目的 `update_project` 则直接提交，没有预检开关。
4. 通过 `inspect_design` 复核，例如 `{"version":2,"pageId":"detail","layerId":"save"}`。工具读取已保存的内容，不读取他人正在输入的文档和未保存画布。若协作区尚未保存，会阻止 AI 保存和预检。请先让协作者完成处理，再重读最新版本。

## 管理图层和排序

通过 `read_project` 的 `view: "design"` 和 `pageId` 查看页面。图层列表从上到下对应 `elements` 数组从后到前。`move_layer` 的 `index` 从 0 开始，代表移动完成后的数组位置。最上层是 `elements.length - 1`。移动页面使用 `move_page`，移到 0 会改变演示起点。

用 `update_layer` 的 `set.name` 修改图层名，保留画面上的 `text`。传 `locked: true` 防止误操作，传 `hidden: true` 隐藏图层。两项都能用 false 取消，传 null 可移除字段。隐藏仍允许有权限的客户端读取原始图层。批量编辑前查看锁定状态，并与用户确认改动。

将多个图层的 `groupId` 设置为相同 ID 可在本页组合，传 null 解除成员关系。操作不会修改控制选项交互的 `groups`。通过 `inspect_design` 指定 `pageId`，在 `layerGroups` 核对组合成员及顺序。参阅[组合和移动示例](design.md#组织图层)。

## 用 AI 配置可操作的选项

> 请在兴趣方向页配置三到四项多选，默认选前三项，只有更改后才能提交。计数、提示、提交按钮随选择变化。放弃后回到上次提交的值，另一个页面展示已提交的名称。先预检，核对跨页重复值、选项总数与触控区。

参考[选择与提交示例](design.md#在一张画板上选择和提交)。`apply_design` 可用顶层 `groups` 整体替换选择组，省略就保留。仅改组时传 `operations: []`。用 `update_layer` 的 `set.behavior` 绑定行为，传 null 可解除绑定。示例中的按钮把选择提交到当前演示并跳转，前提是已有 `interest` 组、`edit` 页的 `save` 图层和 `plan` 页。

```json
{
  "baseVersion": 2,
  "summary": "满足兴趣选择条件后查看计划",
  "operations": [
    {"op":"update_layer","pageId":"edit","layerId":"save","set":{"behavior":{"group":"interest","kind":"submit"},"link":"plan"}}
  ]
}
```

需要按状态显示图层时可独立设置 `set.visibleWhen`。例如 `{"group":"interest","condition":"changed"}` 只在选择与上次提交不同时显示放弃按钮，`{"group":"interest","condition":"selected","value":"economy"}` 只在选中指定方向时显示说明。传 null 移除显示条件并保留行为与跳转。

调用 `inspect_design` 查看 `bindings` 与 `groupStats`。重复值跨页共享，统计按值去重。选项不足或显示条件引用的选项不存在会出现提示，引用不存在的组、默认选中超限和未知字段会阻止保存。MCP 只读写交互规则，每个人的演示选择仅保留在本次浏览器演示中。请在演示里复核未更改、选项不足、提交、返回、放弃和重置路径。

## 设计带状态机和接口的表单

> 先列出当前项目可用的接口。用一张画板做会议室余量查询，限制输入天数为 1、2 或 3。查询中禁止再次提交，成功后显示日期和余量，失败后允许重试。只做预检，列出接口接收的数据和仍需人工核实的响应字段。

1. 读取 `read_project` 和 `design_schema`。编辑凭据的结果含 `connectors`，每项只有 id、name、method、params 和可选 description。管理员按项目配置真实服务，清单不会返回 URL 或密钥。只读和评论凭据不含清单。
2. 按[会议室查询示例](design.md#查询会议室时段)设计 `variables` 和 `machines`，用图层的 `effect.bind` 接输入框，`effect.enable`、`show`、`text` 驱动界面。用 `machine` 与 `event` 触发状态变化，`transition` 指定转场。在 `request` 中使用清单 ID，参数名必须完全匹配。若没有合适接口，向用户说明依赖，不要在原型里嵌入地址或凭据。
3. `apply_design` 可单独替换全部 variables 或全部 machines，省略则保留。仅调整全局定义时可用 `operations: []`。修改图层时，`set.effect` 是完整替换值，传 null 移除。改名或删除定义时，同批修正所有页面和规则中的引用。动态文字写入 `effect.text`，直接修改 `text` 只更新静态文案。
4. 检查 `inspection.variableTypes`、`machineStats`、`apiIds` 和 `bindings`。先消除未声明的变量、事件和类型错误，再核对不可达状态、被遮挡的规则与未配置的接口。语法检查不运行表达式，预检也不会触发业务请求。已保存版本可通过 `inspect_design` 再查。

MCP 不能执行接口请求。编辑者在浏览器中运行原型时，请先核对目标业务、参数和后果。真实写入独立于原型版本，重置演示和撤销设计不会撤销业务操作。接口返回应适合项目编辑者直接查看，映射只决定哪些字段进入演示变量。避免把用户数据和接口结果写入版本或批注。

## 查看评审进度

使用 `review_status`，参数为空对象。它返回当前保存版的 `version`、`status`、`round` 及 `reviews`。每个分组包含职责 `role`、结论 `state`、人数 `count`，以及令牌所属账号是否在此组的 `mine`。不返回个人标识、任务 ID、结论原文或审计历史。已分配的评审只能在账号会话中提交结论。

`unresolvedThreads` 统计项目所有版本尚未解决的讨论。即使所有分组都已通过，旧版问题也可能阻止交付。工具仅提供查询，不代替服务端的交付检查。最终以 `list_versions` 的指定版状态和 `read_version` 的版本内容为准。详见[四个 AI 账号的实际评审记录](interest-handoff.md)。

## 评审演练

可向研发助手提出以下任务。

> 先只读当前版本、未解决讨论和支付结果页。核对超时、重复点击和返回路径，给出尚未被讨论覆盖的疑问。每个疑问都引用原文或页面 ID。等我确认后再发批注，不要修改设计。

假设最新版本为 7，页面 ID 为 `result`，以下分别为工具参数。实际值应从读取结果取得。

`add_comment` 的页面坐标以整页左上角为原点，按页面宽高归一化为 0–1，不使用像素。

```json
{
  "baseVersion": 7,
  "anchor": {"type":"page", "pageId":"result", "x":0.5, "y":0.68},
  "body": "请求超时后，这个按钮是查询原订单，还是重新发起支付？"
}
```

文档批注使用 `{"type":"document","quote":"超时后可重试"}`，引用限制 1000 字。项目级讨论使用 `{"type":"project"}`。调用 `add_comment` 或 `reply_comment` 成功后返回 `posted: true` 和该条讨论的 `threadId`。保留回执，避免多人同时批注时按列表最后一项猜测讨论。已有讨论可从 `list_threads` 查找 ID。回复时用 `reply_comment` 传 `{"threadId":"实际讨论ID","body":"已确认只查询原订单。"}`。单条消息限 8000 字。若发出后连接中断，先查询讨论以免重复发布。

产品助手可先读 `design_schema`，用 `read_project` 读取完整对应页和当前规则，征得同意后调用 `update_project`。以下示例会完整替换该页与正文，适合空白练习项目，真实项目应保留其他规则和图层。

```json
{
  "baseVersion": 7,
  "summary": "超时后只查询原订单",
  "document": "## 超时处理\n提交后禁用支付按钮。超时允许查询原订单，禁止重新提交。",
  "page": {
    "id": "result", "name": "确认支付结果", "device": "app",
    "width": 390, "height": 844,
    "elements": [
      {"id":"notice","type":"text","x":24,"y":180,"w":342,"h":42,"text":"确认支付结果中","size":24},
      {"id":"refresh","type":"button","x":24,"y":548,"w":342,"h":52,"text":"查询订单状态"}
    ]
  }
}
```

遇到 `409` 时重读当前版本、对比原版并合并，经用户同意再提交。禁止只递增版本号强行覆盖。保存成功会返回新版本号，负责人仍需在网页复核内容、处理未结讨论并确认交付。

## 联调和排查

在仓库根目录运行 `go test -race -run '^TestMCP' -count=1 ./...`。这组测试使用临时数据库、TLS 反向代理和官方 SDK 客户端，覆盖读、评论、编辑三种权限、单页与批量更新、预检回滚、图片读取与隔离、协作冲突、跨项目并发隔离、角色降级、撤销及来源校验。它不使用真实项目或模型账户。客户端配置示例按官方文档编写，实际接入时请分别验收目标客户端版本。

| 现象 | 排查方向 |
| --- | --- |
| HTTP 401 | 缺少 `Authorization: Bearer …`、令牌已到期、撤销或成员被移除。检查代理转发和环境变量，避免打印原文 |
| HTTP 403 | 核对 `FORMA_ORIGIN`、反向代理保留的 Host、来源和当前权限。不要放宽来源校验 |
| HTTP 405 | 无状态服务仅使用 POST。不要连接独立 SSE 路径 |
| HTTP 400 或 415 | 检查 Content-Type、Accept 和客户端协议版本，优先使用 SDK。请求须使用 JSON，Accept 应兼容 JSON 和事件流 |
| 工具缺失或结果过大 | 刷新客户端工具目录，检查作用域。先读 outline，按 pageId 查询，用 limit 分页 |
| HTTP 413 | HTTP 请求上限 8 MiB，原型上限 6 MiB，正文上限 512 KiB。缩小图片并保留已有引用 |
