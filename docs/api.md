# Forma HTTP API

Web 端用同源 Cookie 请求 `/api`。本文路径都相对该前缀。AI 客户端使用单独的 `/mcp`，不向 `/api` 传递 Bearer。所有账号只能列出自己参与的项目。

- 写请求发送准确的 `Origin`，或由浏览器提供 `Sec-Fetch-Site: same-origin`。POST 和 PUT 采用 `application/json`。账号请求体上限为 4 KiB，原型联调调用为 64 KiB，其他请求为 8 MiB。JSON 只包含一个对象，多余字段会导致校验失败。
- 成功返回 200，空操作结果为 `{}`，空列表为 `[]`。日期采用 UTC RFC 3339，ID 均为不透明字符串。字符数按 Unicode 码点计算，字节数按 UTF-8 计算。
- 错误体为 `{"error":"中文提示"}`。400 表示字段错误，401 表示凭证无效或过期，403 表示权限不足或来源不允许，404 表示已删除、不存在或无项目访问权，408 表示请求已取消，写请求中断后请先读取当前状态，409 表示冲突，413 表示请求体过大，415 表示媒体类型不支持，429 表示触发限流，500 表示服务异常。
- 项目变更、成员与令牌校验、操作日志写入处于同一数据库事务。读请求使用独立的只读连接。会话、分享和 MCP 凭证在数据库中只保存摘要。反向代理、链路追踪和客户端日志应关闭或脱敏分享请求路径、请求头、请求体和响应体。

## 身份

| 方法与路径 | 请求字段 | 响应 |
| --- | --- | --- |
| `GET /config` | 无 | `{registrationCode:boolean,user:{id,name}|null,canvasReferences?:boolean,canvasLayerPatches?:boolean}`。后两个字段分别表示支持保存时引用已同步设计、[按图层同步画布](media.md#多人编辑画布)。字段缺失时提交完整设计 |
| `POST /register` | `{name,password,code?}` | 登录并返回 `{id,name}` |
| `POST /login` | `{name,password}` | 登录并返回 `{id,name}` |
| `GET /me` | 无 | `{id,name}` |
| `POST /password` | `{currentPassword,newPassword}` | 验证后更换密码，注销该账号全部会话，撤销全部个人 MCP 令牌。已发出的项目分享链接不受影响。 |
| `POST /logout` | `{}` | 退出当前会话 |

用户名唯一，允许 2–32 个汉字、英文字母、数字、下划线或短横线，英文字母不区分大小写。密码长 10–72 字节，服务端使用 bcrypt，成本参数为 11。配置 `FORMA_REGISTRATION_CODE` 后注册须传 `code`。登录、注册与修改密码共享单进程 5 分钟计数窗口，单用户名 12 次，单来源 IP 80 次，密码计算最多并发 4 个。使用反向代理时后端看到的是代理地址，应在代理处再按真实客户端限流。

网页用 `X-Forma-User` 携带当前标签页的账号 ID。若与服务端会话不符，服务端会返回 401，防止账号切换后误用另一人的身份。该字段不能代替登录凭据。

Cookie 有效 7 天，使用 HttpOnly 和 SameSite=Lax。配置 HTTPS 来源后 Cookie 同时启用 Secure 和 `__Host-` 前缀。成功登录刷新当前浏览器的凭证，退出时服务端立即撤销当前会话。

## 权限边界

| 操作 | viewer | commenter | editor | owner |
| --- | --- | --- | --- | --- |
| 查看项目、版本、讨论、成员和活动 | ✓ | ✓ | ✓ | ✓ |
| 归档或恢复自己的列表条目 | ✓ | ✓ | ✓ | ✓ |
| 创建和撤销自己的项目令牌 | ✓ | ✓ | ✓ | ✓ |
| 发起和回复讨论 | | ✓ | ✓ | ✓ |
| 修改内容、提交评审、退回草稿、处理讨论 | | | ✓ | ✓ |
| 读取项目接口清单、从网页登录会话发起联调 | | | ✓ | ✓ |
| 确认交付、管理成员和只读链接 | | | | ✓ |

项目成员可查看完整历史。需要限制为单个版本时，使用只读分享。每个 MCP 令牌只属于一位成员和一个项目，当前有效权限取令牌范围与成员实时权限的交集。读取范围包含项目内容、版本、讨论和仅经 MCP 提供的评审分组统计。评论范围再允许发起和回复讨论，编辑范围再允许写入新草稿。所有 MCP 令牌都不能变更状态、解决讨论、修改权限、查看项目成员列表、审计记录或管理令牌。

## 实时协作和角色评审

- [工作草稿与多人编辑](realtime.md) 包含增量格式、序号、重试及恢复规则。
- [画布、图片与项目推送](media.md) 包含资产归属、快照读取、导入格式与 SSE。
- [评审分工与待办](workflow.md) 包含指定成员、投票、退回、改派与历史记录。

## 项目和版本

项目摘要 `Project` 包含 `{id,title,role,version,status,updatedAt,kind}`。详情 `Detail` 再含 `{document,design,author}`。项目类型 `kind` 可选 `app`、`h5` 或 `web`。标题限 1–100 字，`document` 是最大 512 KiB 的 Markdown 字符串，传空字符串会清空正文。原型 `design` 序列化后最大 6 MiB，参见[原型数据契约](design.md)。

| 方法与路径 | 请求字段 | 响应 |
| --- | --- | --- |
| `GET /projects` | 无 | 每条 `Project` 额外包含 `{archived:boolean,cursor:string}`，已归档排在最后，各组内最近更新优先 |
| `POST /projects` | `{title,kind,document,design,files?}` | `Detail`，初始版本为 1，仅创建者可见 |
| `GET /projects/{id}` | 无 | 当前 `Detail` |
| `GET /projects/{id}/cover` | 无 | 仅限已登录的 Web 项目成员。返回最近保存版本的 `{pages,groups?,variables?,machines?}` 预览数据，跳过 hidden 为 true 的图层，最多取 3 张非空画板，每张前 72 层。省略图层名、锁定和组合信息、正文、内嵌图片、请求及状态机规则，不适合用来还原项目 |
| `PUT /projects/{id}` | `{baseVersion,title,document,design,summary?,liveRevision?,canvasRevision?}` | 新版本 `Detail`，说明最多 500 字 |
| `POST /projects/{id}/archive` | `{archived:boolean}` | 归档或恢复当前用户列表中的该项目 |
| `POST /projects/{id}/status` | `{baseVersion,status}` | 更新状态后的 `Detail` |
| `GET /projects/{id}/versions` | 无 | `{version,title,author,summary,createdAt,status,ai}[]`，版本倒序 |
| `GET /projects/{id}/versions/{number}` | 无 | 指定版本 `Detail`，时间为该版本创建时间 |

画板层叠顺序由 `design.pages[].elements` 数组决定，末尾是顶层。数组中的 `name`、`locked`、`hidden` 与 `groupId` 连同图层 ID 一起参与草稿同步和版本保存。锁定和隐藏只影响编辑与显示，获取完整版本的成员和该版本的只读链接接收者仍可读取图层数据。

只有列表含有 `cursor` 和 `archived`。个人归档只影响本人列表的展示顺序，不会改变访问权限、分享、项目状态或其他成员的列表，也不会生成公开活动。重新加入项目后，个人归档状态默认为未归档。

每个项目的 `cursor` 是最近一次活动 ID 的字符串表示，无活动时为 `"0"`。客户端收到项目 SSE 通知后读取列表，并定期重读作为后备，首次打开或该值发生变化时再加载讨论。只有成功读取讨论后才记录新游标。创建或回复讨论、解决或重新打开讨论、保存版本、切换状态和权限变更都会更新该值。请按字符串比较相等性，不要将其当作连续版本号。若项目从列表中消失，应停止展示其内容并重新检查访问权限。

浏览器编辑者在 `/config` 返回 `canvasReferences: true` 且已同步画布时，可在保存版本时传入 `useSyncedCanvas: true`、`baseVersion` 和准确的 `canvasRevision` 并省略 `design`。序号 0 表示沿用该基线版本的原型。服务器在写锁内核对序号并引用项目自己的快照，仍会检查图片归属与文档版本。成功响应中 `design` 为 `null`，调用方沿用已核对的设计。序号或版本变化返回 409。项目令牌不能使用此模式。未声明该能力的服务端和常规客户端仍使用完整设计。

有未发布的编辑时，必须提交对应的最新 liveRevision 或 canvasRevision，并确保正文和设计与最新共享草稿一致。保存时必须将 `baseVersion` 设为编辑开始时读取的版本。服务器对过期版本返回 409。调用方应保留本地内容，重新读取、比较并合并后再提交。回退历史版本时，复制目标版本内容，用当前版本号提交 PUT，原历史保留。

每次 PUT 都会追加一个 `draft` 版本。负责人或编辑者可以将当前版本从 `draft` 提交到 `review`，也可以从 `review` 退回 `draft`。仅负责人能在无未解决讨论、无未发布工作草稿且全部指定评审通过时将 `review` 变为 `approved`。已确认版本不能退回，修改必须另存新版本。确认之后出现的新讨论不会追溯改变已交付版本，但会阻止下一次确认。

## 原型接口联调

下列路径均接在 `/api` 之后。只有项目 editor 或 owner 的网页登录会话能调用。原型、导入包和分享链接不能自行指定上游地址或凭据。编辑范围的 AI 可以通过 [MCP](mcp.md) 的 `design_schema.connectors` 查看当前项目清单，所有 MCP 凭据均不能发起联调。查看已保存的原型时仍可看到设计中声明的接口 ID 和参数表达式。

| 方法与路径 | 请求 | 响应 |
| --- | --- | --- |
| `GET /projects/{id}/connectors` | 无 | `{id,name,method,params,description?}[]`，未配置时返回 `[]`。method 指上游 GET 或 POST，params 为必填参数名数组 |
| `POST /projects/{id}/connectors/{connector}` | `{"params":{...}}`，无参数也传 `{"params":{}}` | 成功为 200，返回上游 JSON 对象或数组。上游 204 转为 `{"status":204}` |

例如在[研讨室联调](rooms.md)中，按[接口配置样例](examples/rooms-connectors.json)启用 `slots` 后，向 `/api/projects/{id}/connectors/slots` 发送以下 JSON，查询上海业务日期明天 10 点的时段。

```json
{"params":{"day":1,"slot":10}}
```

Forma 将该请求转成上游的 `GET /slots?day=1&slot=10`。对应的 `effect.request` 中，参数值写成[表达式](design.md#查询会议室时段)，发送给 Forma 的值则是表达式计算出的标量。响应中的 `date` 是业务日期字符串，`available` 和 `mine` 分别表示能否预约、是否已由本人预约。创建和取消会改变预约库，演示重置、撤销画布或回退 Forma 版本都不会撤销预约。

### 校验、转发与返回

- `params` 与清单完全匹配，最多 32 项。仅接受布尔值、绝对值不超过 9007199254740991 的数字和不含 NUL 的字符串。每个字符串最多 20000 个 UTF-8 字节，整个调用请求体最多 64 KiB。拒绝数组、嵌套对象、null、多余参数和自定义请求头字段。
- 浏览器到 Forma 始终使用 POST。上游 GET 使用 URL 编码的查询参数，数字采用十进制表示，编码后完整地址最多 8192 字节。上游 POST 直接发送 params 内的 JSON 对象。服务端按配置附加认证和可选的调用者标识，浏览器 Cookie 不转发。网页会在发送前展示接口和参数供确认。
- Forma 在请求发出前、返回上游结果前分别检查当前会话和项目权限。等待上游期间不占用 SQLite 写事务。调用期间被移除或降权的账号无法取得响应，已在上游执行的操作仍可能生效。
- 每个 Forma 进程最多同时处理 16 次联调。上游请求总超时 10 秒，TLS 握手上限 5 秒，响应头上限 32 KiB。仅接受 2xx，不跟随重定向。除 204 外，上游需返回 `application/json` 或以 `+json` 结尾的媒体类型，正文最多 512 KiB，且为单个 JSON 对象或数组。上游错误正文和响应头不会转发。
- 成功的完整 JSON 会返回给调用者。原型的 `map` 只决定哪些值进入演示变量。请在上游做业务授权和字段过滤。调用本身不创建 Forma 版本，业务审计和幂等控制由上游承担。

### 故障与重试

| HTTP 状态 | 排查方式 |
| --- | --- |
| 400、413、415 | 检查参数名与标量类型、编码后 URL 长度、请求体大小和 Content-Type |
| 401、403、404 | 核对登录状态、当前标签页账号、同源请求、成员角色和项目 ID。检查 connector 是否已为该项目配置 |
| 429 | 联调并发已满，等待现有调用完成 |
| 502 | 检查目标可达性、TLS、重定向、上游状态码、响应大小与 JSON 格式。上游 409 等非 2xx 会转为 502，错误提示中保留上游状态码 |
| 504 或浏览器中断 | 上游超时或客户端未收到完整结果。网页联调会在 15 秒时主动停止等待 |

应用不自动重试业务写入。遇到超时、断连、降权或结果映射失败时，应先通过查询接口或上游记录核对操作结果，确认没有生效后再决定是否重新提交。相关部署要求见[接入业务接口](deploy.md#接入业务接口)。

## 讨论和活动

下列路径均接在 `/projects/{id}` 之后。

| 方法与路径 | 请求字段 | 响应 |
| --- | --- | --- |
| `GET /threads` | 无 | `{id,version,anchor,resolved,messages,createdAt}[]`，创建顺序 |
| `POST /threads` | `{baseVersion,anchor,body}` | 创建讨论 |
| `POST /threads/{threadId}/reply` | `{body}` | 回复未解决的讨论 |
| `POST /threads/{threadId}/resolve` | `{resolved:boolean}` | 解决或重新打开讨论 |
| `GET /events` | 无 | `{author,action,createdAt,ai}[]`，最新 100 条 |

`messages` 是按发送先后排列的 `{author,body,createdAt,ai}[]`。正文限 1–8000 字。MCP 发言和操作保留委托人姓名，另标 `ai:true`。讨论保留创建时的版本号，修改原型不会自动迁移坐标。

| 场景 | anchor 示例 | 约束 |
| --- | --- | --- |
| 项目 | `{"type":"project"}` | 不带页面 ID 或坐标 |
| 文档 | `{"type":"document","quote":"验收标准"}` | 可选引用最多 1000 字，可来自渲染文本，不做原文匹配 |
| 原型 | `{"type":"page","pageId":"home","x":0.4,"y":0.15}` | 页面必须存在，坐标为从左上角起算的宽高比例，含 0 和 1 |

## 成员、分享和令牌

下列路径均接在 `/projects/{id}` 之后。成员用户名须完整匹配已有账号，授权不能修改或移除项目所有者。移除成员同时撤销其全部项目令牌，日后重新加入不会使旧令牌恢复。

| 方法与路径 | 请求字段 | 响应 |
| --- | --- | --- |
| `GET /members` | 无 | `{id,name,role}[]` |
| `POST /members` | `{name,role}` | 添加或更新成员角色 |
| `DELETE /members/{userId}` | 无 | 移除成员 |
| `GET /shares` | 无 | `{id,version,expiresAt}[]` |
| `POST /shares` | `{days,baseVersion}` | `{token}` |
| `DELETE /shares/{shareId}` | 无 | 撤销只读链接 |
| `GET /tokens` | 无 | `{id,name,scope,expiresAt}[]`，仅包含自己的令牌 |
| `POST /tokens` | `{days,name,scope}` | `{token}`，名称限 1–60 字 |
| `DELETE /tokens/{tokenId}` | 无 | 撤销个人令牌 |

`days` 取 1–90 的整数。令牌范围 `scope` 取 `read`、`comment`、`edit`，创建时不能超过自身权限。列表只返回有效记录，`token` 仅在创建时返回一次。

持链接者通过 `GET /api/shared/{token}` 直接读取分享时的 `Detail`。角色固定为 `viewer`，作者为空字符串，不含成员、讨论和历史。项目后续修改或变更审批状态不会改变快照。到期或撤销后读取返回 404。撤销不能收回已经下载的内容。使用 `HEAD /api/shared/{token}` 检查分享是否仍有效，仅返回 200 或 404 状态，无需重复下载内容。

## 验证

```sh
go test -race ./...
go test -run '^$' -bench BenchmarkAPIProject -benchmem -benchtime=2s -count=3
```

基准使用临时磁盘数据库、SQLite WAL、一个空白页面和 8 KiB 文档。读测试使用 Go 的并行基准，写测试串行追加版本。计时包含进程内 HTTP 处理、JSON 编解码、会话鉴权、权限检查和 SQL，写操作还包括日志及持久化提交。不包含网络、TLS、浏览器渲染和登录密码计算。并行基准的每操作时间是总用时除以完成请求数，不能解释为单次请求延迟或生产环境容量。
