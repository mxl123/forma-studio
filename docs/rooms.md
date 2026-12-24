# Study room reservations · 栖阅

Two screens cover 13 booking states. Use the [project file](examples/rooms.json) to try the state editor, or run the included Go service for real reservations in a separate SQLite database. No university account is needed. The service runs on the same host as Forma.

## Run the example

1. From the repository root, install the [build prerequisites](../README.md) and start the native server.

   ```sh
   make build rooms
   ./bin/forma
   ```

2. Sign in at [localhost](http://127.0.0.1:7821). Under **新建项目 → 导入** (New project → Import), select `docs/examples/rooms.json`. Import creates a private draft. Copy the ID after `#project/` from the address bar.
3. Stop that instance with Ctrl+C. Substitute the ID below. This helper requires a POSIX shell and OpenSSL.

   ```sh
   ./scripts/with-rooms.sh YOUR_PROJECT_ID
   ```

4. Reload your project. Start **演示** (Play) on the first screen. Choose a time and tap **查询时段** (Check availability). Verify the parameters in the browser and confirm. Enter a topic and tap **确认预约** (Book). Only a confirmed request writes a reservation. Use a fictional topic.

The helper starts both processes, scopes the example catalog to the imported project and generates a new service credential on every run. Keep it running until you finish. Ctrl+C stops both. Run the same command after restarting your computer. Existing bookings stay in `data/rooms.db`. Never use the main Forma database as `ROOMS_DB`. The default Forma backup covers only the workspace.

The helper is for a native checkout. In a container, loopback points to the container itself. If you have an existing catalog or use another host, follow the [operator guide](deploy.md) and register the three endpoints from [rooms-connectors.json](examples/rooms-connectors.json). Restrict the booking service to a trusted network. Use TLS for remote services. Keep credentials outside the project.

## Review a state without a server

Open the second screen and select **设计 → 交互 → 预览状态**. Choose **提交冲突** (Booking conflict). The editor reveals the relevant layers without modifying the saved state, applying rule assignments or contacting the service. Use **还原** to return to the initial state. **交互逻辑 → 状态机** shows the ordered rules. The real request flow starts on the first screen.

![State picker with the conflict result on the canvas](rooms-preview.png)

## 研讨室业务与联调

示例参考[河南工业大学图书馆的研讨间预约规则](https://lib.haut.edu.cn/info/1262/9225.htm)，采用 2 至 6 人和提前三天的限制。302 室、固定两小时场次、取消和凭证规则是本例约定。没有连接学校系统。示例服务只支持一间房，不包含校园身份认证、签到、违约处理或消息通知。

**本地启动。** 在仓库根目录运行 `make build rooms`，然后运行 `./bin/forma`。登录后点击「新建项目 → 导入」，选择 [rooms.json](examples/rooms.json)。复制地址中 `#project/` 后的项目 ID。按 Ctrl+C 停止刚启动的服务，用 `./scripts/with-rooms.sh 项目ID` 启动工作台和预约服务。刷新项目，从第一页演示。未启动预约服务时仍可切换预览状态。

macOS 用户如需双击「启动 Forma.command」一同启动联调，可把已导入的单个项目 ID 写入本机的 `data/rooms-project-id` 文本文件。移走此文件即可恢复默认启动方式。已配置 `FORMA_CONNECTORS_FILE` 时优先使用原有清单。

| 浏览器操作 | 应看到的结果 |
| --- | --- |
| 人数减至 2，再加至 6 | 减号、加号分别在边界禁用，合计从 4 人时变为 12 人时 |
| 两个标签页都选后天 16 点，分别查空闲 | 日期由服务按北京时间换算。两页都显示 16:00–18:00 |
| 主题输入空格或 41 个字 | 确认按钮不可用。输入有效主题后恢复 |
| 两个窗口分别填入不同主题，第一笔确认后再确认第二笔 | 只有第一笔成功。第二笔收到 HTTP 409，显示冲突，保留人数和主题 |
| 本人重新查询，另一个有编辑权限的账号查询相同时段 | 本人可找回原始凭证。另一人只看到已满，拿不到预约主题和凭证 |
| 在两个窗口打开同一预约，一处取消，再从另一处取消 | 第一次释放，第二次显示凭证失效。新预约不受旧凭证影响 |
| 重新查询并预约，最后取消 | 原时段可以再次使用。重置演示不会取消预约 |

![Booking state transitions and guards](rooms-rules.png)

### 请求与权限

在「设计 → 交互 → 交互逻辑」里修改变量、状态机、按钮动作或响应映射。表达式用 `booking` 读取预约状态，当前状态为「查询中」时，先匹配本人已有的凭证，再判断时段是否空闲，最后兜底为已占用。点「查看运行状态」可见当前变量、状态和最近一次请求的结果。

| 接口 | 发送 | 业务结果 |
| --- | --- | --- |
| GET /slots | `day` 为 1、2 或 3，`slot` 为 10、14 或 16 | 返回 `date`、`slot`、`available`、`mine` 以及本人凭证信息。非本人时 `code` 和 `topic` 为空，`seats` 为 0 |
| POST /book | 查询所得的 `date`、`slot`、`seats` 和去掉两端空格的 `topic` | 成功签发 `code`。绝对日期不再有效或该时段已有人预约时返回 409 |
| POST /cancel | 原预约的 `code` | 仅同项目、本人、尚未开始且有效的凭证能释放时段 |

预约服务从工作台转发的身份头识别项目和操作者。数据库对项目、日期和时段建立有效预约唯一索引。取消保留历史记录。服务端只向已授权的编辑成员开放调用，浏览器每次显示实际参数。响应超时或写入结果不明时请重新查询，避免重复提交。

AI 客户端通过 [MCP](mcp.md) 用 `design_schema` 查看接口清单，按 `read_project` 读到的版本提交 `apply_design` 预检，确认后保存，用 `inspect_design` 检查状态可达性和叠放问题。接口请求由登录成员确认。导出文件保留设计声明和初始值，不带运行时的输入、凭证或调用密钥。请勿把机密写进表达式、初值和说明。
